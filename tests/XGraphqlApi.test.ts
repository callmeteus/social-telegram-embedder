import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTweetByFixupxUrl } from "../src/platforms/x/api/FixupxApi";
import { fetchTweetByXGraphql } from "../src/platforms/x/api/XGraphqlApi";

function jsonResponse(status: number, body: unknown): Response {
    return {
        status,
        ok: status >= 200 && status < 300,
        json: async () => body
    } as unknown as Response;
}

function tweetPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        data: {
            tweetResult: {
                result: {
                    __typename: "Tweet",
                    rest_id: "555",
                    core: {
                        user_results: {
                            result: {
                                legacy: {
                                    screen_name: "artist",
                                    name: "Artist",
                                    protected: false
                                }
                            }
                        }
                    },
                    legacy: {
                        full_text: "Hello from GraphQL",
                        extended_entities: {
                            media: [
                                {
                                    type: "photo",
                                    media_url_https: "https://pbs.twimg.com/media/abc.jpg"
                                }
                            ]
                        }
                    },
                    ...overrides
                }
            }
        }
    };
}

function fxTwitterPayload(): Record<string, unknown> {
    return {
        code: 200,
        message: "OK",
        tweet: {
            url: "https://x.com/artist/status/555",
            text: "Fallback body",
            author: { screen_name: "artist" },
            media: {
                photos: [{ url: "https://pbs.twimg.com/media/fallback.jpg" }]
            }
        }
    };
}

describe("fetchTweetByXGraphql", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("requests TweetResultByRestId with the x.com session headers and parses media", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, tweetPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const outcome = await fetchTweetByXGraphql(
            { username: "artist", statusId: "555" },
            "https://fixupx.com/artist/status/555",
            "csrf-token"
        );

        expect(outcome.kind).toBe("ok");
        expect(fetchMock).toHaveBeenCalledTimes(1);

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toContain("/i/api/graphql/");
        expect(url).toContain("/TweetResultByRestId?");
        expect(url).toContain("tweetId%22%3A%22555%22");
        expect(init.credentials).toBe("include");
        expect(init.headers).toMatchObject({
            "x-csrf-token": "csrf-token",
            "x-twitter-auth-type": "OAuth2Session"
        });

        if (outcome.kind !== "ok") {
            throw new Error("expected ok");
        }

        expect(outcome.tweet.text).toContain("@artist");
        expect(outcome.tweet.text).toContain("Hello from GraphQL");
        expect(outcome.tweet.media).toEqual([
            { kind: "photo", url: "https://pbs.twimg.com/media/abc.jpg?name=orig" }
        ]);
        expect(outcome.tweet.originalUrl).toBe("https://x.com/artist/status/555");
    });

    it("parses retweets keeping the original author and the reposter", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, tweetPayload({
            core: {
                user_results: {
                    result: {
                        legacy: { screen_name: "reposter", name: "Reposter", protected: false }
                    }
                }
            },
            legacy: {
                full_text: "RT @original: Original body",
                retweeted_status_result: {
                    result: {
                        __typename: "Tweet",
                        rest_id: "555",
                        core: {
                            user_results: {
                                result: {
                                    legacy: { screen_name: "original", name: "Original", protected: false }
                                }
                            }
                        },
                        legacy: {
                            full_text: "Original body",
                            extended_entities: {
                                media: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/orig.jpg" }]
                            }
                        }
                    }
                }
            }
        })));
        vi.stubGlobal("fetch", fetchMock);

        const outcome = await fetchTweetByXGraphql(
            { username: "reposter", statusId: "555" },
            "https://fixupx.com/reposter/status/555",
            "csrf-token"
        );

        if (outcome.kind !== "ok") {
            throw new Error("expected ok");
        }

        expect(outcome.tweet.text).toContain("<b>reposter</b>");
        expect(outcome.tweet.text).toContain('<a href="https://x.com/original">@original</a>');
        expect(outcome.tweet.text).toContain("Original body");
        expect(outcome.tweet.media).toEqual([
            { kind: "photo", url: "https://pbs.twimg.com/media/orig.jpg?name=orig" }
        ]);
    });

    it("heals missing feature flags reported by X and retries", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(400, {
                errors: [{ message: "The following features cannot be null: brand_new_feature" }]
            }))
            .mockResolvedValueOnce(jsonResponse(200, tweetPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const outcome = await fetchTweetByXGraphql(
            { username: "artist", statusId: "555" },
            "https://fixupx.com/artist/status/555",
            "csrf-token"
        );

        expect(outcome.kind).toBe("ok");
        expect(fetchMock).toHaveBeenCalledTimes(2);

        const secondUrl = fetchMock.mock.calls[1]?.[0] as string;
        expect(decodeURIComponent(secondUrl)).toContain("\"brand_new_feature\":false");
    });

    it("tries the next query id when X rejects the current one", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(404, null))
            .mockResolvedValueOnce(jsonResponse(200, tweetPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const outcome = await fetchTweetByXGraphql(
            { username: "artist", statusId: "555" },
            "https://fixupx.com/artist/status/555",
            "csrf-token"
        );

        expect(outcome.kind).toBe("ok");
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("reports protected posts from a tombstone", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(200, {
            data: {
                tweetResult: {
                    result: {
                        __typename: "TweetTombstone",
                        tombstone: {
                            text: { text: "You're not authorized to view this post." }
                        }
                    }
                }
            }
        })));

        const outcome = await fetchTweetByXGraphql(
            { username: "artist", statusId: "555" },
            "https://fixupx.com/artist/status/555",
            "csrf-token"
        );

        expect(outcome).toEqual({ kind: "protected" });
    });
});

describe("fetchTweetByFixupxUrl with the X session", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("uses the authenticated X API first and does not call FixupX when it succeeds", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, tweetPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const result = await fetchTweetByFixupxUrl("https://fixupx.com/artist/status/555", {
            csrfToken: "csrf-token"
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[0]).toContain("x.com/i/api/graphql/");
        expect(result?.text).toContain("Hello from GraphQL");
        expect(result?.media).toEqual([
            { kind: "photo", url: "https://pbs.twimg.com/media/abc.jpg?name=orig" }
        ]);
    });

    it("falls back to FixupX when the X session is unavailable", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, fxTwitterPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const result = await fetchTweetByFixupxUrl("https://fixupx.com/artist/status/555");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[0]).toContain("api.fxtwitter.com");
        expect(result?.text).toContain("Fallback body");
    });

    it("warns when a protected post had to use the public fallback", async () => {
        const onWarning = vi.fn();
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(401, null))
            .mockResolvedValueOnce(jsonResponse(200, fxTwitterPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const result = await fetchTweetByFixupxUrl("https://fixupx.com/artist/status/555", {
            csrfToken: "csrf-token",
            protectedHint: true,
            onWarning
        });

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result?.text).toContain("Fallback body");
        expect(onWarning).toHaveBeenCalledWith(
            "This post is from a private account. Your X session could not read it, so FixupX/VxTwitter was used as a fallback and the result may be incomplete."
        );
    });

    it("warns when the X API itself reports the post as protected and the fallback runs", async () => {
        const onWarning = vi.fn();
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(200, {
                data: {
                    tweetResult: {
                        result: {
                            __typename: "TweetTombstone",
                            tombstone: { text: { text: "You're not authorized to view this post." } }
                        }
                    }
                }
            }))
            .mockResolvedValueOnce(jsonResponse(200, fxTwitterPayload()));
        vi.stubGlobal("fetch", fetchMock);

        const result = await fetchTweetByFixupxUrl("https://fixupx.com/artist/status/555", {
            csrfToken: "csrf-token",
            onWarning
        });

        expect(result).not.toBeNull();
        expect(onWarning).toHaveBeenCalledTimes(1);
    });

    it("does not warn when the authenticated X API resolves a private post", async () => {
        const onWarning = vi.fn();
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, tweetPayload({
            core: {
                user_results: {
                    result: {
                        legacy: { screen_name: "artist", name: "Artist", protected: true }
                    }
                }
            }
        })));
        vi.stubGlobal("fetch", fetchMock);

        const result = await fetchTweetByFixupxUrl("https://fixupx.com/artist/status/555", {
            csrfToken: "csrf-token",
            protectedHint: true,
            onWarning
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result?.text).toContain("Hello from GraphQL");
        expect(onWarning).not.toHaveBeenCalled();
    });
});
