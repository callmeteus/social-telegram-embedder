import { parseInstagramPostUrl } from "../url/InstagramUrl";
import type { SocialMediaItem } from "../../types";

/** App id the Instagram web client sends with its private media requests. */
const INSTAGRAM_WEB_APP_ID = "936619743392459";

/** Alphabet Instagram uses to encode numeric media ids as shortcodes. */
const SHORTCODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Network timeout for the media lookup, short enough to keep the send click responsive. */
const MEDIA_LOOKUP_TIMEOUT_MS = 8000;

/** Photo or video candidate returned by the private media endpoint. */
interface InstagramApiCandidate {
    width?: number;
    height?: number;
    url?: string;
}

/** One photo, video or carousel entry returned by the private media endpoint. */
interface InstagramApiMediaNode {
    media_type?: number;
    image_versions2?: {
        candidates?: InstagramApiCandidate[];
    };
    video_versions?: InstagramApiCandidate[];
    carousel_media?: InstagramApiMediaNode[];
}

/**
 * Converts an Instagram shortcode into the numeric media id the private API expects.
 *
 * @param shortcode - Shortcode read from the post URL.
 * @returns The decimal media id, or null when the shortcode is not valid base64.
 */
export function shortcodeToMediaId(shortcode: string): string | null {
    let id = 0n;

    for (const character of shortcode) {
        const value = SHORTCODE_ALPHABET.indexOf(character);

        if (value < 0) {
            return null;
        }

        id = id * 64n + BigInt(value);
    }

    return id > 0n ? id.toString() : null;
}

/**
 * Reads the exact media of an Instagram post from the private web endpoint.
 *
 * The page player only exposes DASH tracks, where the video and the audio live in
 * separate files, so the DOM can never produce a playable file. This endpoint returns
 * the progressive mp4 that carries both streams, plus the original photos of a carousel.
 *
 * @param postUrl - Canonical post or reel URL.
 * @returns Media in display order, or null when the post cannot be resolved.
 */
export async function fetchInstagramPostMedia(postUrl: string): Promise<SocialMediaItem[] | null> {
    const identity = parseInstagramPostUrl(postUrl);

    if (!identity) {
        return null;
    }

    const mediaId = shortcodeToMediaId(identity.shortcode);

    if (!mediaId) {
        return null;
    }

    try {
        const response = await requestMediaInfo(mediaId);

        if (!response) {
            return null;
        }

        const nodes = response.flatMap((node) => node.carousel_media ?? [node]);
        const media = nodes
            .map((node) => mediaItemFromNode(node))
            .filter((item): item is SocialMediaItem => item !== null);

        return media.length > 0 ? media : null;
    } catch (err) {
        console.debug("[instagram] media lookup failed for %s: %O", postUrl, err);

        return null;
    }
}

/**
 * Requests the media info endpoint, treating any non JSON answer as unavailable.
 */
async function requestMediaInfo(mediaId: string): Promise<InstagramApiMediaNode[] | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), MEDIA_LOOKUP_TIMEOUT_MS);

    try {
        const response = await fetch(`https://www.instagram.com/api/v1/media/${mediaId}/info/`, {
            credentials: "include",
            headers: {
                "X-IG-App-ID": INSTAGRAM_WEB_APP_ID
            },
            signal: controller.signal
        });

        if (!response.ok) {
            return null;
        }

        const payload = await response.json() as { items?: InstagramApiMediaNode[] };

        return Array.isArray(payload.items) ? payload.items : null;
    } finally {
        clearTimeout(timeout);
    }
}

/**
 * Maps one endpoint media node to a single Telegram-ready media item.
 */
function mediaItemFromNode(node: InstagramApiMediaNode): SocialMediaItem | null {
    const videoUrl = pickLargestUrl(node.video_versions);

    if (videoUrl) {
        return {
            kind: "video",
            url: videoUrl
        };
    }

    const photoUrl = pickLargestUrl(node.image_versions2?.candidates);

    if (photoUrl) {
        return {
            kind: "photo",
            url: photoUrl
        };
    }

    return null;
}

/**
 * Picks the highest resolution HTTP URL from a candidate list.
 */
function pickLargestUrl(candidates: InstagramApiCandidate[] | undefined): string | null {
    let bestUrl: string | null = null;
    let bestArea = -1;

    for (const candidate of candidates ?? []) {
        const url = candidate.url;

        if (!url || !/^https?:\/\//i.test(url)) {
            continue;
        }

        const area = (candidate.width ?? 0) * (candidate.height ?? 0);

        if (area > bestArea) {
            bestArea = area;
            bestUrl = url;
        }
    }

    return bestUrl;
}
