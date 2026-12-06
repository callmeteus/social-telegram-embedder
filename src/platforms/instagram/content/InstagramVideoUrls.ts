/** Kinds of video file Instagram serves for a post. */
export type InstagramVideoUrlKind = "progressive" | "dash-video" | "dash-audio" | "unknown";

/**
 * Classifies an Instagram video URL from the base64 `efg` metadata the CDN encodes on it.
 *
 * The page player streams DASH, where the video and the audio are separate files, so a
 * single DASH URL is never a playable video. Only the progressive versions requested from
 * the media endpoint carry both streams.
 *
 * @param url - Video URL captured from the page or from a request.
 * @returns The kind of file behind the URL.
 */
export function classifyInstagramVideoUrl(url: string): InstagramVideoUrlKind {
    const tag = readEncodingTag(url);

    if (!tag) {
        return "unknown";
    }

    if (tag.includes("progressive")) {
        return "progressive";
    }

    if (tag.includes("audio")) {
        return "dash-audio";
    }

    return tag.includes("dash") ? "dash-video" : "unknown";
}

/**
 * Returns true when a URL only holds the audio track of a DASH stream.
 *
 * @param url - Video URL captured from the page or from a request.
 * @returns True for audio-only files, which must never be sent as a video.
 */
export function isInstagramAudioOnlyUrl(url: string): boolean {
    return classifyInstagramVideoUrl(url) === "dash-audio";
}

/**
 * Reads the `FBEncodingTag` value encoded in the `efg` query parameter.
 */
function readEncodingTag(url: string): string | null {
    let encoded: string | null = null;

    try {
        encoded = new URL(url).searchParams.get("efg");
    } catch {
        return null;
    }

    if (!encoded) {
        return null;
    }

    try {
        const parsed = JSON.parse(atob(encoded)) as { vencode_tag?: unknown };
        const tag = parsed.vencode_tag;

        return typeof tag === "string" ? tag : null;
    } catch {
        return null;
    }
}
