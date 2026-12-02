import { fetchInstagramPostMedia } from "../api/InstagramMediaApi";
import { isInstagramAudioOnlyUrl } from "./InstagramVideoUrls";
import type { SocialMediaItem } from "../../types";

/** Media smaller than this is usually a player placeholder rather than the real post file. */
const MIN_INLINE_BYTES = 4096;

/**
 * Resolves the media of an Instagram post.
 *
 * The private media endpoint is preferred because the page player only exposes DASH
 * tracks, where the video and the audio are separate files. The page DOM is used as a
 * fallback, and any blob video it still holds is read into inline bytes that survive the
 * runtime message. Direct CDN URLs are kept as-is so the worker can download them once
 * for every destination.
 *
 * @param media - Media captured from the post DOM.
 * @param postUrl - Canonical post or reel URL, used to look up the exact media.
 * @returns Media ready to be sent, without audio-only files.
 */
export async function resolveInstagramMedia(
    media: SocialMediaItem[],
    postUrl?: string
): Promise<SocialMediaItem[]> {
    const apiMedia = postUrl ? await fetchInstagramPostMedia(postUrl) : null;

    if (apiMedia && apiMedia.length > 0) {
        return apiMedia;
    }

    const resolved = await Promise.all(media.map(async (item) => {
        if (item.kind === "video" && isInstagramAudioOnlyUrl(item.url)) {
            return null;
        }

        if (!item.url.startsWith("blob:")) {
            return item;
        }

        const inlineBlob = await readInlineBlob(item.url);

        if (!inlineBlob) {
            return null;
        }

        return {
            ...item,
            inlineBlob
        };
    }));

    return resolved.filter((item): item is SocialMediaItem => item !== null);
}

/**
 * Reads a browser blob URL into base64 bytes.
 */
async function readInlineBlob(url: string): Promise<SocialMediaItem["inlineBlob"] | undefined> {
    try {
        const response = await fetch(url);

        if (!response.ok) {
            return undefined;
        }

        const blob = await response.blob();

        if (blob.size < MIN_INLINE_BYTES) {
            return undefined;
        }

        const buffer = await blob.arrayBuffer();

        return {
            base64: arrayBufferToBase64(buffer),
            mimeType: blob.type.startsWith("video/") ? blob.type : "video/mp4"
        };
    } catch (err) {
        console.debug("[instagram] could not read blob video %s: %O", url, err);

        return undefined;
    }
}

/**
 * Encodes bytes as base64 in small chunks to avoid call-stack limits.
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;

    for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }

    return btoa(binary);
}
