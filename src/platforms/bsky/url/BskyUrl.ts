/** Hosts that serve Bluesky web pages. */
const BSKY_PAGE_HOSTS = new Set([
    "bsky.app",
    "www.bsky.app"
]);

/** Identity parsed from a Bluesky post page URL. */
export interface BskyPostIdentity {
    /** Author handle as shown in the URL path, without the leading @. */
    handle: string;
    /** Post record key (rkey) from the path. */
    postId: string;
    /** Normalized share URL used as the source link and caption target. */
    canonicalUrl: string;
}

/**
 * Parses a Bluesky post URL into its stable identity.
 *
 * @param rawUrl Absolute or relative Bluesky URL.
 * @returns The post identity, or null when the URL is not a shareable post page.
 */
export function parseBskyPostUrl(rawUrl: string): BskyPostIdentity | null {
    let url: URL;

    try {
        url = new URL(rawUrl, "https://bsky.app/");
    } catch {
        return null;
    }

    const host = url.hostname.toLowerCase().replace(/^www\./, "");

    if (!BSKY_PAGE_HOSTS.has(host)) {
        return null;
    }

    const segments = url.pathname.split("/").filter(Boolean);

    // Shape: /profile/<handle>/post/<rkey>. Handle may contain dots and must not be a did route.
    if (segments.length !== 4 || segments[0] !== "profile" || segments[2] !== "post") {
        return null;
    }

    const handle = segments[1] ?? "";
    const postId = segments[3] ?? "";

    if (!handle || !postId) {
        return null;
    }

    return {
        handle,
        postId,
        canonicalUrl: `https://bsky.app/profile/${handle}/post/${postId}`
    };
}

/**
 * Normalizes a Bluesky URL to its canonical post form, dropping tracking parameters.
 *
 * @param rawUrl Absolute or relative Bluesky URL.
 * @returns The canonical URL, or null when the URL is not a shareable post page.
 */
export function normalizeBskyPostUrl(rawUrl: string): string | null {
    return parseBskyPostUrl(rawUrl)?.canonicalUrl ?? null;
}

/**
 * Builds the canonical post URL for the current Bluesky page.
 *
 * @param location Current page location.
 * @returns The canonical URL, or null when the page is not a post view.
 */
export function bskyPostUrlFromPage(
    location: Pick<Location, "href"> = window.location
): string | null {
    return normalizeBskyPostUrl(location.href);
}
