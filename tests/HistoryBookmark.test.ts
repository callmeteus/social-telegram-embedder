import { describe, expect, it } from "vitest";
import { shouldUnbookmark } from "../src/platforms/x/content/history/HistoryReview";

interface BookmarkOptions {
    label?: string;
    title?: string;
    pressed?: boolean;
    testId?: string;
}

function bookmark(options: BookmarkOptions = {}): HTMLElement {
    const button = document.createElement("button");

    if (options.label !== undefined) {
        button.setAttribute("aria-label", options.label);
    }

    if (options.title !== undefined) {
        button.setAttribute("title", options.title);
    }

    if (options.pressed !== undefined) {
        button.setAttribute("aria-pressed", String(options.pressed));
    }

    if (options.testId !== undefined) {
        button.setAttribute("data-testid", options.testId);
    }

    return button;
}

describe("shouldUnbookmark", () => {
    it("clicks the bookmark of a saved post, in English and Portuguese", () => {
        expect(shouldUnbookmark(bookmark({ label: "Remove Bookmark" }))).toBe(true);
        expect(shouldUnbookmark(bookmark({ label: "Remover dos itens salvos" }))).toBe(true);
        expect(shouldUnbookmark(bookmark({ label: "Bookmark", pressed: true }))).toBe(true);
        expect(shouldUnbookmark(bookmark({ title: "Remove from Bookmarks" }))).toBe(true);
        expect(shouldUnbookmark(bookmark({ testId: "removeBookmark" }))).toBe(true);
    });

    it("leaves an unsaved post alone", () => {
        expect(shouldUnbookmark(bookmark({ label: "Bookmark" }))).toBe(false);
        expect(shouldUnbookmark(bookmark({ label: "Salvar", testId: "bookmark" }))).toBe(false);
        expect(shouldUnbookmark(bookmark())).toBe(false);
    });
});
