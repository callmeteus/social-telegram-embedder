import { afterEach, describe, expect, it, vi } from "vitest";
import {
    fetchInstagramPostMedia,
    shortcodeToMediaId
} from "../src/platforms/instagram/api/InstagramMediaApi";
import {
    classifyInstagramVideoUrl,
    isInstagramAudioOnlyUrl
} from "../src/platforms/instagram/content/InstagramVideoUrls";

/**
 * Builds a CDN video URL carrying the base64 encoding tag Instagram adds to every request.
 */
function videoUrlWithTag(host: string, tag: string): string {
    const encoded = btoa(JSON.stringify({ vencode_tag: tag }));

    return `https://${host}.cdninstagram.com/o1/v/t2/f2/m86/clip.mp4?efg=${encodeURIComponent(encoded)}`;
}

/**
 * Stubs the media endpoint with one canned payload.
 */
function mockMediaEndpoint(payload: unknown, status = 200): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: status >= 200 && status < 300,
        status,
        json: async () => payload
    });

    vi.stubGlobal("fetch", fetchMock);

    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("shortcodeToMediaId", () => {
    it("decodes a shortcode into the media id the API expects", () => {
        expect(shortcodeToMediaId("Dfatis3x6oq")).toBe("4024729513744640554");
    });

    it("rejects characters outside the Instagram alphabet", () => {
        expect(shortcodeToMediaId("not a shortcode!")).toBeNull();
        expect(shortcodeToMediaId("")).toBeNull();
    });
});

describe("fetchInstagramPostMedia", () => {
    it("returns the progressive mp4 of a reel instead of the DASH tracks", async () => {
        const videoUrl = videoUrlWithTag("instagram", "xpv_progressive.INSTAGRAM.CLIPS.C3.720.dash_baseline_1_v1");
        const fetchMock = mockMediaEndpoint({
            items: [
                {
                    media_type: 2,
                    video_versions: [
                        {
                            width: 480,
                            height: 854,
                            url: "https://instagram.cdninstagram.com/low.mp4"
                        },
                        {
                            width: 720,
                            height: 1280,
                            url: videoUrl
                        }
                    ],
                    image_versions2: {
                        candidates: [
                            {
                                width: 720,
                                height: 1280,
                                url: "https://instagram.cdninstagram.com/cover.jpg"
                            }
                        ]
                    }
                }
            ]
        });

        const media = await fetchInstagramPostMedia("https://www.instagram.com/reel/Dfatis3x6oq/");

        expect(media).toEqual([
            {
                kind: "video",
                url: videoUrl
            }
        ]);
        expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
            "https://www.instagram.com/api/v1/media/4024729513744640554/info/"
        );
    });

    it("maps every slide of a carousel in display order", async () => {
        mockMediaEndpoint({
            items: [
                {
                    media_type: 8,
                    carousel_media: [
                        {
                            media_type: 1,
                            image_versions2: {
                                candidates: [
                                    {
                                        width: 1080,
                                        height: 1350,
                                        url: "https://instagram.cdninstagram.com/first.jpg"
                                    }
                                ]
                            }
                        },
                        {
                            media_type: 2,
                            video_versions: [
                                {
                                    width: 1080,
                                    height: 1920,
                                    url: "https://instagram.cdninstagram.com/second.mp4"
                                }
                            ]
                        },
                        {
                            media_type: 1,
                            image_versions2: {
                                candidates: [
                                    {
                                        width: 1080,
                                        height: 1350,
                                        url: "https://instagram.cdninstagram.com/third.jpg"
                                    }
                                ]
                            }
                        }
                    ]
                }
            ]
        });

        const media = await fetchInstagramPostMedia("https://www.instagram.com/p/ABC123def45/");

        expect(media).toEqual([
            {
                kind: "photo",
                url: "https://instagram.cdninstagram.com/first.jpg"
            },
            {
                kind: "video",
                url: "https://instagram.cdninstagram.com/second.mp4"
            },
            {
                kind: "photo",
                url: "https://instagram.cdninstagram.com/third.jpg"
            }
        ]);
    });

    it("returns null when the endpoint does not answer with post items", async () => {
        mockMediaEndpoint({ message: "login_required" }, 401);

        expect(await fetchInstagramPostMedia("https://www.instagram.com/p/ABC123def45/")).toBeNull();
    });

    it("returns null for URLs that are not a post", async () => {
        const fetchMock = mockMediaEndpoint({ items: [] });

        expect(await fetchInstagramPostMedia("https://www.instagram.com/reels/")).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("returns null when the request fails", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

        expect(await fetchInstagramPostMedia("https://www.instagram.com/p/ABC123def45/")).toBeNull();
    });
});

describe("classifyInstagramVideoUrl", () => {
    it("separates the progressive file from the DASH video and audio tracks", () => {
        expect(classifyInstagramVideoUrl(
            videoUrlWithTag("instagram", "xpv_progressive.INSTAGRAM.CLIPS.C3.720.dash_baseline_1_v1")
        )).toBe("progressive");
        expect(classifyInstagramVideoUrl(
            videoUrlWithTag("instagram", "ig-xpvds.clips.igwww-C3.dash_r2evevp9-r1gen2vp9_q80")
        )).toBe("dash-video");
        expect(classifyInstagramVideoUrl(
            videoUrlWithTag("instagram", "ig-xpvds.clips.igwww-C3.dash_ln_heaac_vbr3_audio")
        )).toBe("dash-audio");
    });

    it("treats a URL without encoding metadata as unknown", () => {
        expect(classifyInstagramVideoUrl("https://scontent.cdninstagram.com/v/clip.mp4")).toBe("unknown");
        expect(classifyInstagramVideoUrl("not a url")).toBe("unknown");
    });

    it("flags only the audio track as audio-only", () => {
        expect(isInstagramAudioOnlyUrl(
            videoUrlWithTag("instagram", "ig-xpvds.clips.igwww-C3.dash_ln_heaac_vbr3_audio")
        )).toBe(true);
        expect(isInstagramAudioOnlyUrl(
            videoUrlWithTag("instagram", "ig-xpvds.clips.igwww-C3.dash_r2evevp9-r1gen2vp9_q80")
        )).toBe(false);
        expect(isInstagramAudioOnlyUrl("https://scontent.cdninstagram.com/v/clip.mp4")).toBe(false);
    });
});
