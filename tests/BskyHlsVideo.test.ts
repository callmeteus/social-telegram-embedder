import { afterEach, describe, expect, it, vi } from "vitest";
import {
    BSKY_MAX_VIDEO_BYTES,
    fetchBskyHlsVideo,
    parseHlsSegments,
    pickHlsVariant
} from "../src/platforms/bsky/content/BskyHlsVideo";

const PLAYLIST_URL = "https://video.bsky.app/watch/did:plc:abc/cid/playlist.m3u8";

function textResponse(text: string): Response {
    return {
        ok: true,
        text: async () => text
    } as unknown as Response;
}

function bytesResponse(bytes: Uint8Array): Response {
    return {
        ok: true,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    } as unknown as Response;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("pickHlsVariant", () => {
    it("picks the highest-bandwidth variant from a master playlist", () => {
        const master = [
            "#EXTM3U",
            "#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360",
            "video_360p.m3u8",
            "#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1920x1080",
            "video_1080p.m3u8",
            "#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720",
            "video_720p.m3u8"
        ].join("\n");

        expect(pickHlsVariant(master, PLAYLIST_URL)).toBe("https://video.bsky.app/watch/did:plc:abc/cid/video_1080p.m3u8");
    });

    it("returns null for a media playlist", () => {
        const media = ["#EXTM3U", "#EXT-X-TARGETDURATION:4", "segment_0.m4s"].join("\n");

        expect(pickHlsVariant(media, PLAYLIST_URL)).toBeNull();
    });
});

describe("parseHlsSegments", () => {
    it("collects the init segment and ordered segment URLs", () => {
        const media = [
            "#EXTM3U",
            "#EXT-X-VERSION:6",
            '#EXT-X-MAP:URI="video_1080p_init.mp4"',
            "#EXTINF:4.000,",
            "video_1080p_0.m4s",
            "#EXTINF:4.000,",
            "video_1080p_1.m4s"
        ].join("\n");

        expect(parseHlsSegments(media, PLAYLIST_URL)).toEqual({
            initUrl: "https://video.bsky.app/watch/did:plc:abc/cid/video_1080p_init.mp4",
            segmentUrls: [
                "https://video.bsky.app/watch/did:plc:abc/cid/video_1080p_0.m4s",
                "https://video.bsky.app/watch/did:plc:abc/cid/video_1080p_1.m4s"
            ]
        });
    });

    it("rejects encrypted playlists", () => {
        const encrypted = [
            "#EXTM3U",
            '#EXT-X-KEY:METHOD=AES-128,URI="key.key"',
            "segment_0.ts"
        ].join("\n");

        expect(parseHlsSegments(encrypted, PLAYLIST_URL)).toBeNull();
    });

    it("rejects byte-range playlists", () => {
        const byteRange = [
            "#EXTM3U",
            "#EXTINF:4.000,",
            "video.mp4",
            "#EXT-X-BYTERANGE:1000@0"
        ].join("\n");

        expect(parseHlsSegments(byteRange, PLAYLIST_URL)).toBeNull();
    });

    it("rejects playlists without segments", () => {
        expect(parseHlsSegments("#EXTM3U\n", PLAYLIST_URL)).toBeNull();
    });
});

describe("fetchBskyHlsVideo", () => {
    it("downloads the init segment and every segment, in order", async () => {
        const initBytes = new Uint8Array([1, 2, 3]);
        const segmentBytes = new Uint8Array([4, 5, 6, 7]);
        const fetchMock = vi.fn((url: string) => {
            if (url === PLAYLIST_URL) {
                return Promise.resolve(textResponse([
                    "#EXTM3U",
                    '#EXT-X-MAP:URI="video_init.mp4"',
                    "video_0.m4s",
                    "video_1.m4s"
                ].join("\n")));
            }

            if (url.endsWith("video_init.mp4")) {
                return Promise.resolve(bytesResponse(initBytes));
            }

            return Promise.resolve(bytesResponse(url.endsWith("video_0.m4s") ? segmentBytes : new Uint8Array([8])));
        }) as unknown as typeof fetch;

        vi.stubGlobal("fetch", fetchMock);

        const video = await fetchBskyHlsVideo(PLAYLIST_URL);

        expect(video?.mimeType).toBe("video/mp4");

        const decoded = atob(video?.base64 ?? "");

        expect([...decoded].map((char) => char.charCodeAt(0))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("labels transport stream playlists without an init segment as mp2t", async () => {
        vi.stubGlobal("fetch", vi.fn((url: string) => {
            if (url === PLAYLIST_URL) {
                return Promise.resolve(textResponse(["#EXTM3U", "segment_0.ts"].join("\n")));
            }

            return Promise.resolve(bytesResponse(new Uint8Array([9])));
        }) as unknown as typeof fetch);

        expect((await fetchBskyHlsVideo(PLAYLIST_URL))?.mimeType).toBe("video/mp2t");
    });

    it("follows the master playlist to the highest variant", async () => {
        const variantUrl = "https://video.bsky.app/watch/did:plc:abc/cid/video_720p.m3u8";
        const fetchMock = vi.fn((url: string) => {
            if (url === PLAYLIST_URL) {
                return Promise.resolve(textResponse([
                    "#EXTM3U",
                    "#EXT-X-STREAM-INF:BANDWIDTH=100000",
                    "video_360p.m3u8",
                    "#EXT-X-STREAM-INF:BANDWIDTH=900000",
                    "video_720p.m3u8"
                ].join("\n")));
            }

            if (url === variantUrl) {
                return Promise.resolve(textResponse(["#EXTM3U", "seg.m4s"].join("\n")));
            }

            return Promise.resolve(bytesResponse(new Uint8Array([1])));
        }) as unknown as typeof fetch;

        vi.stubGlobal("fetch", fetchMock);

        const video = await fetchBskyHlsVideo(PLAYLIST_URL);

        expect(video?.base64).toBe("AQ==");
    });

    it("returns null when a segment download fails", async () => {
        vi.stubGlobal("fetch", vi.fn((url: string) => {
            if (url === PLAYLIST_URL) {
                return Promise.resolve(textResponse(["#EXTM3U", "seg.m4s"].join("\n")));
            }

            return Promise.resolve({ ok: false } as unknown as Response);
        }) as unknown as typeof fetch);

        expect(await fetchBskyHlsVideo(PLAYLIST_URL)).toBeNull();
    });

    it("returns null when the joined video exceeds the size cap", async () => {
        vi.stubGlobal("fetch", vi.fn((url: string) => {
            if (url === PLAYLIST_URL) {
                return Promise.resolve(textResponse(["#EXTM3U", "seg.m4s"].join("\n")));
            }

            return Promise.resolve(bytesResponse(new Uint8Array(BSKY_MAX_VIDEO_BYTES + 1)));
        }) as unknown as typeof fetch);

        expect(await fetchBskyHlsVideo(PLAYLIST_URL)).toBeNull();
    });
});
