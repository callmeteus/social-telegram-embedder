import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryReviewPanel } from "../src/platforms/x/content/history/HistoryReviewPanel";
import type { HistoryCard } from "../src/platforms/x/content/history/HistoryCard";

function card(overrides: Partial<HistoryCard> = {}): HistoryCard {
    return {
        url: "https://fixupx.com/artista/status/1",
        author: "@artista",
        body: "Arte nova",
        captionText: "@artista\n\nArte nova",
        previewUrls: ["https://pbs.twimg.com/media/a.jpg", "https://pbs.twimg.com/media/b.jpg"],
        sendUrls: [
            "https://pbs.twimg.com/media/a.jpg?name=orig",
            "https://pbs.twimg.com/media/b.jpg?name=orig"
        ],
        hasVideo: false,
        hiddenMedia: 0,
        ...overrides
    };
}

function openPanel(): { panel: HistoryReviewPanel; onMediaChoice: ReturnType<typeof vi.fn> } {
    const onMediaChoice = vi.fn();
    const panel = new HistoryReviewPanel({
        onYes: vi.fn(),
        onNo: vi.fn(),
        onClose: vi.fn(),
        onMediaChoice
    });

    document.body.appendChild(panel.element);

    return { panel, onMediaChoice };
}

const thumbs = (): HTMLButtonElement[] => Array.from(
    document.querySelectorAll<HTMLButtonElement>(".x2tg-history-panel__thumb")
);

describe("HistoryReviewPanel media choice", () => {
    afterEach(() => {
        document.querySelector(".x2tg-history-panel")?.remove();
    });

    it("offers one button per image and an all-images chip on multi-photo posts", () => {
        const { panel } = openPanel();

        panel.setCard(card());

        expect(thumbs()).toHaveLength(2);
        expect(document.querySelector(".x2tg-history-panel__all")?.textContent).toBe("All 2 images");
        expect(document.querySelector(".x2tg-history-panel__all--selected")).toBeTruthy();
    });

    it("selects a single image and reports it, then returns to all images", () => {
        const { panel, onMediaChoice } = openPanel();

        panel.setCard(card());
        thumbs()[1]?.click();

        expect(onMediaChoice).toHaveBeenCalledWith(1);
        expect(thumbs()[1]?.getAttribute("aria-pressed")).toBe("true");
        expect(thumbs()[0]?.getAttribute("aria-pressed")).toBe("false");
        expect(document.querySelector(".x2tg-history-panel__all--selected")).toBeNull();

        (document.querySelector(".x2tg-history-panel__all") as HTMLButtonElement).click();

        expect(onMediaChoice).toHaveBeenLastCalledWith(null);
        expect(document.querySelector(".x2tg-history-panel__all--selected")).toBeTruthy();
    });

    it("does not split the media of videos or truncated grids", () => {
        const { panel } = openPanel();

        panel.setCard(card({ hasVideo: true }));

        expect(thumbs()).toHaveLength(0);
        expect(document.querySelector(".x2tg-history-panel__all")).toBeNull();
        expect(document.querySelectorAll(".x2tg-history-panel__media img")).toHaveLength(2);
    });

    it("shows the post author, body and progress counters", () => {
        const { panel } = openPanel();

        panel.setCard(card());
        panel.setProgress(2, 5);

        expect(document.querySelector(".x2tg-history-panel__author")?.textContent).toBe("@artista");
        expect(document.querySelector(".x2tg-history-panel__text")?.textContent).toBe("Arte nova");
        expect(document.querySelector(".x2tg-history-panel__progress")?.textContent).toBe("2 sent · 5 seen");
    });
});
