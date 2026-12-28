import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({
    dismissProgressToast: vi.fn(),
    morphProgressToast: vi.fn(),
    showToast: vi.fn()
}));

vi.mock("../src/content/ui/Toast", () => ({
    ...spies,
    updateProgressToast: vi.fn(),
    openOptionsPage: vi.fn()
}));

import { handleSendPostDone } from "../src/content/send/SendResultHandler";
import {
    registerPendingSend,
    resetPendingSends,
    wasRecentlySent
} from "../src/content/send/PendingSend";
import { ContentMessageType } from "../src/core/network/SendProgress";

function done(requestId: string, result: Parameters<typeof handleSendPostDone>[0]["result"]) {
    return { type: ContentMessageType.SEND_POST_DONE as const, requestId, result };
}

beforeEach(() => {
    spies.dismissProgressToast.mockClear();
    spies.morphProgressToast.mockReset().mockReturnValue(false);
    spies.showToast.mockClear();
    resetPendingSends();
});

afterEach(() => {
    resetPendingSends();
});

describe("handleSendPostDone", () => {
    it("morphs the progress toast into the outcome and starts the resend debounce", () => {
        spies.morphProgressToast.mockReturnValue(true);
        registerPendingSend("r1", {
            dedupeKey: "c1:https://x.com/a/status/1",
            destinations: [{ ref: { type: "CHANNEL", channelId: "c1" }, label: "Canal A" }]
        });

        handleSendPostDone(done("r1", { ok: true, outcomes: [{ label: "Canal A", ok: true }] }));

        expect(spies.morphProgressToast).toHaveBeenCalledWith("r1", "Sent to Canal A", "success");
        expect(spies.showToast).not.toHaveBeenCalled();
        expect(spies.dismissProgressToast).not.toHaveBeenCalled();
        expect(wasRecentlySent("c1:https://x.com/a/status/1")).toBe(true);
    });

    it("does not debounce a failed send", () => {
        spies.morphProgressToast.mockReturnValue(true);
        registerPendingSend("r2", {
            dedupeKey: "c1:https://x.com/a/status/1",
            destinations: [{ ref: { type: "CHANNEL", channelId: "c1" }, label: "Canal A" }]
        });

        handleSendPostDone(done("r2", { ok: false, error: "Falhou" }));

        expect(spies.morphProgressToast).toHaveBeenCalledWith("r2", "Falhou", "error");
        expect(spies.showToast).not.toHaveBeenCalled();
        expect(wasRecentlySent("c1:https://x.com/a/status/1")).toBe(false);
    });

    it("still shows the result when the page was reloaded mid-send", () => {
        handleSendPostDone(done("r3", {
            ok: true,
            outcomes: [
                { label: "Canal A", ok: true },
                { label: "Canal B", ok: true }
            ]
        }));

        expect(spies.morphProgressToast).toHaveBeenCalledWith("r3", "Sent to 2 destinations", "success");
        expect(spies.showToast).toHaveBeenCalledWith("Sent to 2 destinations", "success");
    });

    it("shows the private fallback warning alongside the success toast", () => {
        handleSendPostDone(done("r4", {
            ok: true,
            warning: "Private fallback warning",
            outcomes: [{ label: "Canal A", ok: true }]
        }));

        expect(spies.showToast).toHaveBeenNthCalledWith(1, "Private fallback warning", "info");
        expect(spies.showToast).toHaveBeenNthCalledWith(2, "Sent to Canal A", "success");
    });
});
