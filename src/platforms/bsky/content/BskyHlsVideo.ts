/**
 * Bluesky serves videos only as HLS playlists, which Telegram cannot ingest.
 * This module downloads every playlist segment in the browser and concatenates
 * the bytes into a single file: fMP4 segments share one init segment (EXT-X-MAP),
 * so byte concatenation yields a valid progressive file.
 */

/** Cap on the assembled video so the inline runtime message stays transferable. */
export const BSKY_MAX_VIDEO_BYTES = 48 * 1024 * 1024;

/** Inline media descriptor matching SocialMediaInlineBlob. */
export interface BskyInlineVideo {
    base64: string;
    mimeType: string;
}

/**
 * Fetches a URL as text, returning null on any failure.
 */
async function fetchText(url: string): Promise<string | null> {
    try {
        const response = await fetch(url);

        if (!response.ok) {
            return null;
        }

        return await response.text();
    } catch (err) {
        console.debug("[bsky] HLS playlist fetch failed for %s: %O", url, err);
        return null;
    }
}

/**
 * Resolves a possibly relative URI against the playlist URL.
 */
function absoluteUri(uri: string, baseUrl: string): string {
    try {
        return new URL(uri, baseUrl).toString();
    } catch {
        return uri;
    }
}

/**
 * Picks the highest-bandwidth variant from a master playlist, if the playlist is one.
 *
 * @param text Playlist text.
 * @param playlistUrl Absolute URL of the playlist, used to resolve variant URIs.
 * @returns The chosen variant URL, or null when the text is already a media playlist.
 */
export function pickHlsVariant(text: string, playlistUrl: string): string | null {
    const lines = text.split(/\r?\n/);
    let best: { bandwidth: number; uri: string } | null = null;

    for (let index = 0; index < lines.length; index++) {
        if (!lines[index]?.startsWith("#EXT-X-STREAM-INF")) {
            continue;
        }

        const bandwidth = Number(lines[index]?.match(/BANDWIDTH=(\d+)/)?.[1] ?? 0);
        const uri = lines[index + 1]?.trim();

        if (!uri || uri.startsWith("#")) {
            continue;
        }

        if (!best || bandwidth > best.bandwidth) {
            best = { bandwidth, uri: absoluteUri(uri, playlistUrl) };
        }
    }

    return best?.uri ?? null;
}

/**
 * Extracts the init segment URI and the ordered segment URIs from a media playlist.
 * Encrypted or byte-range playlists are rejected because raw byte concatenation
 * would produce a broken file.
 *
 * @param text Media playlist text.
 * @param playlistUrl Absolute URL of the playlist.
 * @returns Segment plan, or null when the playlist cannot be joined raw.
 */
export function parseHlsSegments(
    text: string,
    playlistUrl: string
): { initUrl: string | null; segmentUrls: string[] } | null {
    if (/EXT-X-KEY:(?!METHOD=NONE)/.test(text)) {
        return null;
    }

    if (text.includes("EXT-X-BYTERANGE")) {
        return null;
    }

    const lines = text.split(/\r?\n/);
    let initUrl: string | null = null;
    const segmentUrls: string[] = [];

    for (const line of lines) {
        const trimmed = line.trim();

        if (!trimmed) {
            continue;
        }

        if (trimmed.startsWith("#EXT-X-MAP:")) {
            if (trimmed.includes("BYTERANGE")) {
                return null;
            }

            const uri = trimmed.match(/URI="([^"]+)"/)?.[1];

            if (uri) {
                initUrl = absoluteUri(uri, playlistUrl);
            }
            continue;
        }

        if (trimmed.startsWith("#")) {
            continue;
        }

        segmentUrls.push(absoluteUri(trimmed, playlistUrl));
    }

    if (segmentUrls.length === 0) {
        return null;
    }

    return { initUrl, segmentUrls };
}

/**
 * Concatenates byte arrays into one buffer.
 */
function concatBytes(chunks: Uint8Array[]): Uint8Array {
    const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;

    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return merged;
}

/**
 * Encodes bytes as base64 in chunks, mirroring the TikTok inline video path.
 */
function toBase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000;
    let binary = "";

    for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }

    return btoa(binary);
}

/**
 * Downloads an HLS playlist and joins all segments into one inline video.
 *
 * @param playlistUrl Absolute URL of the media playlist (or a master playlist).
 * @param onProgress Optional byte progress callback for the assembled video.
 * @returns The inline video, or null when the playlist cannot be joined.
 */
export async function fetchBskyHlsVideo(
    playlistUrl: string,
    onProgress?: (bytes: number) => void
): Promise<BskyInlineVideo | null> {
    let text = await fetchText(playlistUrl);

    if (!text) {
        return null;
    }

    let mediaUrl = playlistUrl;
    const variantUrl = pickHlsVariant(text, playlistUrl);

    if (variantUrl) {
        mediaUrl = variantUrl;
        text = await fetchText(variantUrl);

        if (!text) {
            return null;
        }
    }

    const plan = parseHlsSegments(text, mediaUrl);

    if (!plan) {
        return null;
    }

    const urls = plan.initUrl ? [plan.initUrl, ...plan.segmentUrls] : plan.segmentUrls;
    const chunks: Uint8Array[] = [];
    let total = 0;

    for (const url of urls) {
        try {
            const response = await fetch(url);

            if (!response.ok) {
                return null;
            }

            const buffer = await response.arrayBuffer();

            total += buffer.byteLength;

            if (total > BSKY_MAX_VIDEO_BYTES) {
                console.debug("[bsky] HLS video exceeds the %d byte cap", BSKY_MAX_VIDEO_BYTES);
                return null;
            }

            chunks.push(new Uint8Array(buffer));
            onProgress?.(total);
        } catch (err) {
            console.debug("[bsky] HLS segment fetch failed for %s: %O", url, err);
            return null;
        }
    }

    const firstUrl = urls[0] ?? "";
    const isTransportStream = /\.ts(\?|$)/i.test(firstUrl) && !plan.initUrl;
    const mimeType = isTransportStream ? "video/mp2t" : "video/mp4";

    return {
        base64: toBase64(concatBytes(chunks)),
        mimeType
    };
}
