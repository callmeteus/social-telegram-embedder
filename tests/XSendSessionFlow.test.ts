import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({
    sendRuntimeMessage: vi.fn(),
    updateProgressToast: vi.fn(),
    dismissProgressToast: vi.fn(),
    morphProgressToast: vi.fn(() => false),
    showToast: vi.fn()
}));

vi.mock("../src/core/extension", () => ({
    isExtensionContextValid: () => true,
    sendRuntimeMessage: spies.sendRuntimeMessage
}));

vi.mock("../src/content/ui/Toast", () => ({
    updateProgressToast: spies.updateProgressToast,
    dismissProgressToast: spies.dismissProgressToast,
    morphProgressToast: spies.morphProgressToast,
    showToast: spies.showToast,
    openOptionsPage: vi.fn()
}));

import { sendPostToDestinations } from "../src/content/send/SendPost";
import { resetPendingSends } from "../src/content/send/PendingSend";
import { isXPostProtected } from "../src/platforms/x/content/XPostSnapshot";
import { xPlatform } from "../src/platforms/x";
import { SocialPlatformId } from "../src/platforms/types";

function clearCookies(): void {
    for (const name of document.cookie.split(";")) {
        const key = name.split("=")[0]?.trim();

        if (key) {
            document.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
        }
    }
}

beforeEach(() => {
    spies.sendRuntimeMessage.mockReset().mockResolvedValue({ accepted: true, requestId: "r1" });
    spies.updateProgressToast.mockReset();
    spies.dismissProgressToast.mockReset();
    spies.showToast.mockReset();
    resetPendingSends();
    clearCookies();
});

afterEach(() => {
    clearCookies();
    resetPendingSends();
    vi.unstubAllGlobals();
});

describe("sendPostToDestinations X session context", () => {
    it("passes the ct0 csrf token and the protected DOM hint to the background", async () => {
        document.cookie = "ct0=csrf-token-123; path=/";
        document.cookie = "auth_token=secret; path=/";

        await sendPostToDestinations({
            platformId: SocialPlatformId.X,
            destinations: [{ ref: { type: "CHANNEL", channelId: "c1" }, label: "Canal" }],
            postUrl: "https://fixupx.com/artist/status/555",
            xProtectedHint: true
        });

        expect(spies.sendRuntimeMessage).toHaveBeenCalledTimes(1);
        const message = spies.sendRuntimeMessage.mock.calls[0]?.[0] as {
            xWebSession?: { csrfToken?: string; protectedHint?: boolean };
        };

        expect(message.xWebSession).toEqual({
            csrfToken: "csrf-token-123",
            protectedHint: true
        });
    });

    it("does not send X session data for another platform", async () => {
        document.cookie = "ct0=csrf-token-123; path=/";

        await sendPostToDestinations({
            platformId: SocialPlatformId.FACEBOOK,
            destinations: [{ ref: { type: "CHANNEL", channelId: "c1" }, label: "Canal" }],
            postUrl: "https://www.facebook.com/page/posts/1"
        });

        const message = spies.sendRuntimeMessage.mock.calls[0]?.[0] as {
            xWebSession?: unknown;
        };

        expect(message.xWebSession).toBeUndefined();
    });
});

describe("xPlatform.fetchPost with the X session", () => {
    it("returns the tweet from the authenticated GraphQL API with no fallback request", async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            status: 200,
            ok: true,
            json: async () => ({
                data: {
                    tweetResult: {
                        result: {
                            __typename: "Tweet",
                            rest_id: "555",
                            core: {
                                user_results: {
                                    result: {
                                        legacy: { screen_name: "artist", name: "Artist", protected: true }
                                    }
                                }
                            },
                            legacy: {
                                full_text: "Private post body",
                                extended_entities: {
                                    media: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/p.jpg" }]
                                }
                            }
                        }
                    }
                }
            })
        });
        vi.stubGlobal("fetch", fetchMock);
        const onWarning = vi.fn();

        const post = await xPlatform.fetchPost("https://fixupx.com/artist/status/555", {
            xCsrfToken: "csrf-token",
            xProtectedHint: true,
            onWarning
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[0]).toContain("x.com/i/api/graphql/");
        expect(post?.embedUrl).toBe("https://fixupx.com/artist/status/555");
        expect(post?.text).toContain("Private post body");
        expect(post?.media).toEqual([
            { kind: "photo", url: "https://pbs.twimg.com/media/p.jpg?name=orig" }
        ]);
        expect(onWarning).not.toHaveBeenCalled();
    });

    it("falls back to FixupX and reports the private warning when the session fails", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({ status: 401, ok: false, json: async () => null })
            .mockResolvedValueOnce({
                status: 200,
                ok: true,
                json: async () => ({
                    code: 200,
                    message: "OK",
                    tweet: {
                        url: "https://x.com/artist/status/555",
                        text: "Fallback text",
                        author: { screen_name: "artist" },
                        media: { photos: [{ url: "https://pbs.twimg.com/media/f.jpg" }] }
                    }
                })
            });
        vi.stubGlobal("fetch", fetchMock);
        const onWarning = vi.fn();

        const post = await xPlatform.fetchPost("https://fixupx.com/artist/status/555", {
            xCsrfToken: "csrf-token",
            xProtectedHint: true,
            onWarning
        });

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls[1]?.[0]).toContain("api.fxtwitter.com");
        expect(post?.text).toContain("Fallback text");
        expect(onWarning).toHaveBeenCalledWith(
            "This post is from a private account. Your X session could not read it, so FixupX/VxTwitter was used as a fallback and the result may be incomplete."
        );
    });
});

describe("isXPostProtected", () => {
    it("detects the protected lock in the tweet author row", () => {
        document.body.innerHTML = `
            <article data-testid="tweet">
                <div data-testid="User-Name">
                    <span data-testid="icon-lock"></span>
                    <span>Private Artist</span>
                </div>
            </article>
        `;

        expect(isXPostProtected(document.querySelector("article"))).toBe(true);
    });

    it("detects localized protected labels and ignores regular posts", () => {
        document.body.innerHTML = `
            <article data-testid="tweet" id="private">
                <div data-testid="User-Name">
                    <svg aria-label="Conta protegida"></svg>
                </div>
            </article>
            <article data-testid="tweet" id="public">
                <div data-testid="User-Name"><span>Public Artist</span></div>
            </article>
        `;

        expect(isXPostProtected(document.querySelector("#private"))).toBe(true);
        expect(isXPostProtected(document.querySelector("#public"))).toBe(false);
        expect(isXPostProtected(null)).toBe(false);
    });
});
