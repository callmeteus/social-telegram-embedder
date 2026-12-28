import { buildSocialPostText, SocialCaptionAuthorStyle } from "../../../core/telegram/SocialCaption";
import type { SocialMediaItem, SocialPostSnapshot } from "../../types";
import { normalizeBskyPostUrl, bskyPostUrlFromPage } from "../url/BskyUrl";
import { toBskyFullsizeUrl } from "../api/BskyAppViewApi";
import { fetchBskyHlsVideo } from "./BskyHlsVideo";

/** Markers that identify a Bluesky feed item root in the DOM. */
const BSKY_ITEM_TESTID_PREFIXES = ["feedItem-by-", "postThreadItem-by-"];

/** Attribute set on a Bluesky post root after its send button has been injected. */
export const BSKY_INJECTED_ATTR = "data-x2tg-bsky-injected";

/** Text prefixes used by Bluesky to flag reposts, per supported locales. */
const REPOST_MARKER_PATTERN = /^(?:reposted|repostado)\s+(?:by|por)\s+(.+)$/i;

/** Fills for Bluesky image thumbnails; avatar crops use other fills and must be ignored. */
const FEED_THUMBNAIL_PATTERN = /cdn\.bsky\.app\/img\/feed_thumbnail\//i;

/** Host serving Bluesky video thumbnails and playlists. */
const VIDEO_THUMBNAIL_PATTERN = /video\.bsky\.app\/watch\/.+\/thumbnail\.(jpg|png|webp)/i;

/** Interactive control markers used to locate the action row of a post. */
const ACTION_CONTROL_SELECTOR = 'button, [role="button"]';

/**
 * Finds every Bluesky post root in the scanned subtree.
 *
 * @param root Subtree to scan.
 * @returns Post item roots in document order.
 */
export function findBskyPostItems(root: ParentNode): Element[] {
    if (!(root instanceof Element || root instanceof Document || root instanceof DocumentFragment)) {
        return [];
    }

    const selector = BSKY_ITEM_TESTID_PREFIXES
        .map((prefix) => `[data-testid^="${prefix}"]`)
        .join(", ");

    const items = Array.from(root.querySelectorAll(selector))
        .filter((item) => !item.parentElement?.closest(selector));

    if (root instanceof Element && BSKY_ITEM_TESTID_PREFIXES.some((prefix) =>
        root.getAttribute("data-testid")?.startsWith(prefix)
    )) {
        items.unshift(root);
    }

    return items;
}

/**
 * Checks whether an element is a Bluesky post item root.
 */
export function isBskyPostItem(element: Element): boolean {
    return BSKY_ITEM_TESTID_PREFIXES.some((prefix) =>
        element.getAttribute("data-testid")?.startsWith(prefix) ?? false
    );
}

/**
 * Reads the post URL from a Bluesky post item, falling back to the current page URL.
 *
 * @param item Post item root.
 * @returns The canonical post URL, or null when the item has no link and the page is not a post view.
 */
export function bskyPostUrlFromItem(item: Element): string | null {
    for (const link of Array.from(item.querySelectorAll("a[href]"))) {
        const href = link.getAttribute("href") ?? "";

        if (/^\/profile\/[^/]+\/post\/[^/]+/.test(href)) {
            return normalizeBskyPostUrl(href);
        }
    }

    return bskyPostUrlFromPage(window.location);
}

/**
 * Extracts the post text from a Bluesky postText element, preserving paragraph breaks.
 *
 * @param postText The postText element.
 * @returns The rendered text with newlines between paragraphs.
 */
export function extractBskyPostText(postText: Element): string {
    const parts: string[] = [];

    for (const node of Array.from(postText.childNodes)) {
        if (node instanceof HTMLBRElement) {
            parts.push("");
            continue;
        }

        if (node instanceof HTMLElement) {
            const text = (node.textContent ?? "").trim();

            if (text) {
                parts.push(text);
            }
            continue;
        }

        const text = (node.textContent ?? "").trim();

        if (text) {
            parts.push(text);
        }
    }

    return parts
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Finds the main post text element of a Bluesky post item.
 * Quote embeds carry their own postText, nested inside the item, so the main
 * text is the one without a postText ancestor within the item.
 *
 * @param item Post item root.
 * @returns The main postText element, or null when the item holds none.
 */
export function findBskyMainPostText(item: Element): Element | null {
    for (const postText of Array.from(item.querySelectorAll('[data-testid="postText"]'))) {
        const nestedPostText = postText.parentElement?.closest('[data-testid="postText"]');

        if (nestedPostText && item.contains(nestedPostText) && nestedPostText !== item) {
            continue;
        }

        return postText;
    }

    return null;
}

/**
 * Extracts author and repost attribution from a Bluesky post item.
 *
 * @param item Post item root.
 * @param postUrl Canonical post URL, used to resolve the author handle.
 * @returns Author display name, handle, profile link and reposter display name.
 */
export function extractBskyAttribution(
    item: Element,
    postUrl: string | null
): { authorName: string; authorHandle: string; authorUrl: string; repostedBy: string } {
    const authorHandle = postUrl ? new URL(postUrl).pathname.split("/")[2] ?? "" : "";
    let authorName = "";
    let repostedBy = "";

    for (const link of Array.from(item.querySelectorAll("a[href]"))) {
        const href = link.getAttribute("href") ?? "";

        if (!href.startsWith("/profile/") || href.includes("/post/")) {
            continue;
        }

        const text = (link.textContent ?? "").trim();

        if (!text) {
            continue;
        }

        // The repost header link sits above the author link and reads "Reposted by X".
        const reposterMatch = text.match(REPOST_MARKER_PATTERN);

        if (reposterMatch?.[1]) {
            repostedBy = reposterMatch[1].trim();
            continue;
        }

        // The author link href matches the profile segment of the post URL; its
        // text is "Display name @handle", so the handle suffix is dropped.
        if (!authorName && href.replace(/\/+$/, "") === `/profile/${authorHandle}`) {
            authorName = text.replace(/\s+@\S+$/, "").trim();
        }
    }

    return {
        authorName,
        authorHandle,
        authorUrl: authorHandle ? `https://bsky.app/profile/${authorHandle}` : "",
        repostedBy
    };
}

/**
 * Resolves the media attached to a Bluesky post item.
 * Images are upgraded from feed thumbnails to fullsize URLs; videos are
 * handled separately by buildBskySnapshot through the HLS downloader.
 *
 * @param item Post item root.
 * @returns Photo items in attachment order.
 */
export function extractBskyMedia(item: Element): SocialMediaItem[] {
    const media: SocialMediaItem[] = [];
    const seen = new Set<string>();

    for (const image of Array.from(item.querySelectorAll("img[src]"))) {
        const src = image.getAttribute("src") ?? "";

        if (!src.startsWith("https://") || !FEED_THUMBNAIL_PATTERN.test(src)) {
            continue;
        }

        const url = toBskyFullsizeUrl(src);

        if (seen.has(url)) {
            continue;
        }

        seen.add(url);
        media.push({ kind: "photo", url });
    }

    return media;
}

/**
 * Finds the video of a Bluesky post item.
 * The HLS playlist shares the path of the rendered thumbnail; a video element
 * that is already playing exposes its playlist source directly.
 *
 * @param item Post item root.
 * @returns The video plan with thumbnail and playlist URLs, or null when the post has no video.
 */
export function findBskyVideo(
    item: Element
): { thumbnailUrl: string | null; playlistUrl: string } | null {
    const playingSrc = item.querySelector("video[src]")?.getAttribute("src") ?? "";
    const playlistFromPlayer = /^https:\/\/video\.bsky\.app\/.+/i.test(playingSrc) ? playingSrc : null;

    for (const image of Array.from(item.querySelectorAll("img[src]"))) {
        const src = image.getAttribute("src") ?? "";
        const match = src.match(VIDEO_THUMBNAIL_PATTERN);

        if (!match) {
            continue;
        }

        const thumbnailUrl = src;
        const playlistUrl = playlistFromPlayer ?? src.replace(/\/thumbnail\.[a-z0-9]+$/i, "/playlist.m3u8");

        if (!/^https:\/\/video\.bsky\.app\/.+/i.test(playlistUrl)) {
            continue;
        }

        return { thumbnailUrl, playlistUrl };
    }

    if (playlistFromPlayer) {
        return { thumbnailUrl: null, playlistUrl: playlistFromPlayer };
    }

    return null;
}

/**
 * Builds only the caption text of a Bluesky post, without touching media.
 * Used for the synchronous caption draft so the picker opens before the
 * video download starts.
 *
 * @param item Post item root.
 * @returns The caption text with author attribution.
 */
export function buildBskyCaptionText(item: Element): string {
    const postUrl = bskyPostUrlFromItem(item);
    const attribution = extractBskyAttribution(item, postUrl);
    const postText = findBskyMainPostText(item);

    return buildSocialPostText({
        body: postText ? extractBskyPostText(postText) : "",
        pageName: attribution.authorName || attribution.authorHandle,
        repostedBy: attribution.repostedBy,
        authorUrl: attribution.authorUrl || postUrl || undefined,
        authorStyle: SocialCaptionAuthorStyle.NAME
    });
}

/**
 * Builds a Bluesky post snapshot from the DOM, with author attribution and media.
 * Videos are downloaded from the HLS playlist and joined in the browser; when that
 * fails, the video thumbnail is sent as a photo and the link stays in the caption.
 *
 * @param item Post item root.
 * @returns Text and media captured from the item.
 */
export async function buildBskySnapshot(item: Element): Promise<SocialPostSnapshot> {
    const postUrl = bskyPostUrlFromItem(item);
    const attribution = extractBskyAttribution(item, postUrl);
    const postText = findBskyMainPostText(item);
    const body = postText ? extractBskyPostText(postText) : "";
    const media = extractBskyMedia(item);
    const video = findBskyVideo(item);

    if (video) {
        const inlineVideo = await fetchBskyHlsVideo(video.playlistUrl);

        media.push(inlineVideo
            ? {
                kind: "video",
                url: video.playlistUrl,
                inlineBlob: inlineVideo
            }
            : { kind: "photo", url: video.thumbnailUrl ?? video.playlistUrl });
    }

    return {
        text: buildSocialPostText({
            body,
            pageName: attribution.authorName || attribution.authorHandle,
            repostedBy: attribution.repostedBy,
            authorUrl: attribution.authorUrl || postUrl || undefined,
            authorStyle: SocialCaptionAuthorStyle.NAME
        }),
        media
    };
}

/**
 * Finds the last interactive control of a Bluesky post action row, used as the
 * template for the injected Telegram send button.
 *
 * @param item Post item root.
 * @returns The reference control, or null when the item has none.
 */
export function findBskyActionControl(item: Element): HTMLElement | null {
    const controls = Array.from(item.querySelectorAll(ACTION_CONTROL_SELECTOR))
        .filter((control) => !(control instanceof HTMLElement && control.classList.contains("x2tg-send-button")));

    return (controls.at(-1) as HTMLElement | undefined) ?? null;
}
