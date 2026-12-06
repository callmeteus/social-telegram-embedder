import { describe, expect, it } from "vitest";
import { readRateLimitSeconds } from "../src/platforms/x/content/history/HistoryReview";
import { publishSendDone, waitForSendDone } from "../src/content/send/SendOutcomeBus";
import { ContentMessageType } from "../src/core/network/SendProgress";

describe("readRateLimitSeconds", () => {
    it("uses the structured flood wait when the sender provides it", () => {
        expect(readRateLimitSeconds(42, null)).toBe(42);
        expect(readRateLimitSeconds(0.4, null)).toBe(1);
    });

    it("reads retry after from the bot API message", () => {
        expect(readRateLimitSeconds(undefined, "Too Many Requests: retry after 15")).toBe(15);
    });

    it("assumes a short wait for an unnumbered flood or rate limit error", () => {
        expect(readRateLimitSeconds(undefined, "FLOOD_WAIT_60")).toBe(30);
        expect(readRateLimitSeconds(undefined, "Too many requests")).toBe(30);
        expect(readRateLimitSeconds(undefined, "Rate limit exceeded")).toBe(30);
    });

    it("returns null for every other failure", () => {
        expect(readRateLimitSeconds(undefined, null)).toBeNull();
        expect(readRateLimitSeconds(undefined, "Chat not found")).toBeNull();
        expect(readRateLimitSeconds(0, null)).toBeNull();
    });
});

describe("send outcome bus", () => {
    it("hands the final outcome to the caller waiting for it", async () => {
        const waiting = waitForSendDone("req-1", 1000);

        publishSendDone({
            type: ContentMessageType.SEND_POST_DONE,
            requestId: "req-1",
            result: { ok: true }
        });

        await expect(waiting).resolves.toMatchObject({ requestId: "req-1", result: { ok: true } });
    });

    it("gives up when the worker never answers", async () => {
        await expect(waitForSendDone("req-2", 5)).resolves.toBeNull();
    });

    it("ignores outcomes nobody is waiting for", () => {
        expect(() => publishSendDone({
            type: ContentMessageType.SEND_POST_DONE,
            requestId: "req-3",
            result: { ok: true }
        })).not.toThrow();
    });
});
