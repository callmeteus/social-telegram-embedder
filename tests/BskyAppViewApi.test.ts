import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBskyPost, toBskyFullsizeUrl } from "../src/platforms/bsky/api/BskyAppViewApi";

const imageUrl = "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc@jpeg";
const videoThumbUrl = "https://video.bsky.app/watch/did:plc:abc/bafkvideocid/thumbnail.jpg";

function jsonResponse(body: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body
    } as unknown as Response;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("toBskyFullsizeUrl", () => {
    it("rewrites feed thumbnails to the fullsize variant", () => {
        expect(toBskyFullsizeUrl("https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/cid@jpeg"))
            .toBe("https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/cid@jpeg");
    });

    it("forces the @jpeg suffix on extensionless CDN URLs so the payload is a real JPEG", () => {
        expect(toBskyFullsizeUrl("https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/bafkreiabc"))
            .toBe("https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc@jpeg");
        expect(toBskyFullsizeUrl("https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc"))
            .toBe("https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc@jpeg");
    });

    it("keeps non-feed URLs untouched", () => {
        expect(toBskyFullsizeUrl("https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg"))
            .toBe("https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg");
    });

    it("keeps non-thumbnail URLs untouched", () => {
        expect(toBskyFullsizeUrl("https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg"))
            .toBe("https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg");
    });
});

describe("fetchBskyPost", () => {
    it("returns null for non-post URLs", async () => {
        expect(await fetchBskyPost("https://bsky.app/profile/x.example")).toBeNull();
    });

    it("builds the post from an image post served by the AppView", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
            posts: [{
                author: {
                    displayName: "Rál",
                    handle: "ral-jiktar.bsky.social"
                },
                record: {
                    text: "Olá mundo"
                },
                embed: {
                    $type: "app.bsky.embed.images#view",
                    images: [
                        { fullsize: imageUrl },
                        { thumb: "https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/second@jpeg" }
                    ]
                }
            }]
        }));

        vi.stubGlobal("fetch", fetchMock);

        const post = await fetchBskyPost("https://bsky.app/profile/ral-jiktar.bsky.social/post/3kabc");

        expect(post?.text).toBe("Rál\n\nOlá mundo");
        expect(post?.media).toEqual([
            { kind: "photo", url: imageUrl },
            { kind: "photo", url: "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/second@jpeg" }
        ]);
        expect(post?.sourceUrl).toBe("https://bsky.app/profile/ral-jiktar.bsky.social/post/3kabc");
    });

    it("sends video posts as their thumbnail because Bluesky only serves HLS playlists", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
            posts: [{
                author: { handle: "bob.example" },
                record: { text: "v" },
                embed: {
                    $type: "app.bsky.embed.video#view",
                    video: {
                        playlist: "https://video.bsky.app/watch/did:plc:abc/cid/playlist.m3u8",
                        thumbnail: videoThumbUrl
                    }
                }
            }]
        }));

        vi.stubGlobal("fetch", fetchMock);

        const post = await fetchBskyPost("https://bsky.app/profile/bob.example/post/3kxyz");

        expect(post?.media).toEqual([{ kind: "photo", url: videoThumbUrl }]);
    });

    it("keeps direct mp4 videos as video media", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
            posts: [{
                author: { handle: "bob.example" },
                record: { text: "v" },
                embed: {
                    $type: "app.bsky.embed.video#view",
                    video: {
                        playlist: "https://video.bsky.app/watch/did:plc:abc/cid/video.mp4",
                        thumbnail: videoThumbUrl
                    }
                }
            }]
        }));

        vi.stubGlobal("fetch", fetchMock);

        const post = await fetchBskyPost("https://bsky.app/profile/bob.example/post/3kxyz");

        expect(post?.media).toEqual([{ kind: "video", url: "https://video.bsky.app/watch/did:plc:abc/cid/video.mp4" }]);
    });

    it("includes the quoted post text in the caption", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
            posts: [{
                author: { displayName: "Alice" },
                record: { text: "mira isso" },
                quote: {
                    author: { displayName: "Bob" },
                    record: { text: "post original" }
                }
            }]
        }));

        vi.stubGlobal("fetch", fetchMock);

        const post = await fetchBskyPost("https://bsky.app/profile/alice.example/post/3kabc");

        expect(post?.text).toBe("Alice\n\nmira isso\n\nBob:\npost original");
        expect(post?.media).toEqual([]);
    });

    it("returns null when the AppView has no matching post", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ posts: [] })));

        expect(await fetchBskyPost("https://bsky.app/profile/bob.example/post/3kxyz")).toBeNull();
    });

    it("returns null when the AppView request fails", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 500)));

        expect(await fetchBskyPost("https://bsky.app/profile/bob.example/post/3kxyz")).toBeNull();
    });
});
