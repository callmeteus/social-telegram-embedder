import { describe, expect, it } from "vitest";
import {
    bskyPostUrlFromPage,
    normalizeBskyPostUrl,
    parseBskyPostUrl
} from "../src/platforms/bsky/url/BskyUrl";

describe("normalizeBskyPostUrl", () => {
    it("normalizes a canonical post URL and drops tracking parameters", () => {
        expect(normalizeBskyPostUrl("https://bsky.app/profile/ral-jiktar.bsky.social/post/3kabc123?utm_source=share#x"))
            .toBe("https://bsky.app/profile/ral-jiktar.bsky.social/post/3kabc123");
    });

    it("keeps handles with dots and custom domains intact", () => {
        expect(normalizeBskyPostUrl("https://bsky.app/profile/ral.jiktar.example.com/post/3kabc"))
            .toBe("https://bsky.app/profile/ral.jiktar.example.com/post/3kabc");
    });

    it("accepts a bare www host", () => {
        expect(normalizeBskyPostUrl("https://www.bsky.app/profile/alice.bsky.social/post/abc"))
            .toBe("https://bsky.app/profile/alice.bsky.social/post/abc");
    });

    it("rejects profile pages, feed pages and foreign hosts", () => {
        expect(normalizeBskyPostUrl("https://bsky.app/profile/ral-jiktar.bsky.social")).toBeNull();
        expect(normalizeBskyPostUrl("https://bsky.app/profile/ral-jiktar.bsky.social/feed")).toBeNull();
        expect(normalizeBskyPostUrl("https://bsky.app/search?q=x")).toBeNull();
        expect(normalizeBskyPostUrl("https://example.com/profile/x/post/1")).toBeNull();
        expect(normalizeBskyPostUrl("not a url")).toBeNull();
    });
});

describe("parseBskyPostUrl", () => {
    it("returns the handle and record key for a canonical URL", () => {
        const identity = parseBskyPostUrl("https://bsky.app/profile/bob.example/post/3kxyz");

        expect(identity?.handle).toBe("bob.example");
        expect(identity?.postId).toBe("3kxyz");
    });

    it("rejects routes that name something else than a post", () => {
        expect(parseBskyPostUrl("https://bsky.app/profile/bob.example/lists/3l")?.postId).toBeUndefined();
        expect(parseBskyPostUrl("https://bsky.app/profile/bob.example/post")).toBeNull();
    });
});

describe("bskyPostUrlFromPage", () => {
    it("resolves the post URL from the current page location", () => {
        expect(bskyPostUrlFromPage({ href: "https://bsky.app/profile/alice.bsky.social/post/123" }))
            .toBe("https://bsky.app/profile/alice.bsky.social/post/123");
    });

    it("returns null on non-post pages", () => {
        expect(bskyPostUrlFromPage({ href: "https://bsky.app/" })).toBeNull();
    });
});
