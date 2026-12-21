import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/core/storage/Storage", () => ({
    isConfigReady: () => true,
    loadConfig: async () => ({})
}));

vi.mock("../src/content/ui/picker", () => ({
    showDestinationPicker: (opts: { onSend: (destinations: unknown[]) => void }) => {
        opts.onSend([]);
    }
}));

import { openHistoryReview } from "../src/platforms/x/content/history/HistoryReview";
import { SocialPlatformId } from "../src/platforms/types";

vi.mock("../src/platforms/site", () => ({
    getPlatformSiteForUrl: () => ({ id: SocialPlatformId.X })
}));

function tweet(id: string): string {
    return `<div role="link" data-href="/u/status/${id}"><article data-testid="tweet">
        <div data-testid="User-Name"><a href="/u">U</a></div>
        <div data-testid="tweetText">Post ${id}</div>
        <a href="/u/status/${id}">2h</a>
    </article></div>`;
}

describe("history idle", () => {
    afterEach(() => {
        vi.useRealTimers();
        (document.querySelector(".x2tg-history-panel__close") as HTMLButtonElement | null)?.click();
        document.body.innerHTML = "";
        window.history.replaceState(null, "", "/");
    });

    it("ends quickly when the feed cannot scroll and X shows no spinner", async () => {
        vi.useFakeTimers();
        window.scrollBy = vi.fn();
        document.elementFromPoint = () => null;
        window.history.replaceState(null, "", "/i/history");
        document.body.innerHTML = `<header data-page-header><div><h1>History</h1></div></header><main><div>Save posts for later</div></main>`;

        await openHistoryReview();
        // No posts at all: only the stalled scans should be needed, not the full idle window.
        await vi.advanceTimersByTimeAsync(3000);

        expect(document.querySelector(".x2tg-history-panel__status")?.textContent).toBe("End of history");
    });

    it("waits while X still shows its loading spinner", async () => {
        vi.useFakeTimers();
        window.scrollBy = vi.fn();
        document.elementFromPoint = () => null;
        window.history.replaceState(null, "", "/i/history");
        document.body.innerHTML = `<header data-page-header><div><h1>History</h1></div></header><main><div role="progressbar">loading</div></main>`;

        await openHistoryReview();
        await vi.advanceTimersByTimeAsync(2000);

        expect(document.querySelector(".x2tg-history-panel__status")?.textContent).not.toBe("End of history");

        // A stuck spinner still cannot keep the session loading forever.
        await vi.advanceTimersByTimeAsync(10000);

        expect(document.querySelector(".x2tg-history-panel__status")?.textContent).toBe("End of history");
    });

    it("finishes after answering every post", async () => {
        vi.useFakeTimers();
        window.scrollBy = vi.fn();
        document.elementFromPoint = () => null;
        window.history.replaceState(null, "", "/i/history");
        document.body.innerHTML = `<header data-page-header><div><h1>History</h1></div></header><main>${tweet("1")}${tweet("2")}</main>`;

        await openHistoryReview();
        await vi.advanceTimersByTimeAsync(1000);

        for (let i = 0; i < 2; i++) {
            (document.querySelector(".x2tg-history-panel__answer--no") as HTMLButtonElement).click();
            await vi.advanceTimersByTimeAsync(1000);
        }

        await vi.advanceTimersByTimeAsync(30000);
        expect(document.querySelector(".x2tg-history-panel__status")?.textContent).toBe("End of history");
    });
});
