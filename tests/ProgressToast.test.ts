import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissProgressToast, morphProgressToast, updateProgressToast } from "../src/content/ui/Toast";

const INDETERMINATE_CLASS = "x2tg-toast__progress-track--indeterminate";

function track(): HTMLElement {
    return document.querySelector(".x2tg-toast__progress-track")!;
}

function bar(): HTMLElement {
    return document.querySelector(".x2tg-toast__progress-bar")!;
}

function elapsed(): string {
    return document.querySelector(".x2tg-toast__elapsed")?.textContent ?? "";
}

describe("progress toast", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = "";
    });

    afterEach(() => {
        dismissProgressToast("req");
        vi.runAllTimers();
        vi.useRealTimers();
    });

    it("keeps an animated bar visible while no percentage is known", () => {
        updateProgressToast("req", "Enviando mídia para o Telegram...");

        expect(track().classList.contains(INDETERMINATE_CLASS)).toBe(true);
        expect(bar().style.width).toBe("");
    });

    it("switches to the real percentage once it arrives and back when it is gone", () => {
        updateProgressToast("req", "Enviando mídia para o Telegram...");
        updateProgressToast("req", "Enviando mídia para o Telegram...", 42);

        expect(track().classList.contains(INDETERMINATE_CLASS)).toBe(false);
        expect(bar().style.width).toBe("42%");

        updateProgressToast("req", "Enviando link complementar...");

        expect(track().classList.contains(INDETERMINATE_CLASS)).toBe(true);
    });

    it("clamps out-of-range percentages", () => {
        updateProgressToast("req", "Baixando mídia...", 140);

        expect(bar().style.width).toBe("100%");
    });

    it("shows the elapsed time only after a few seconds without finishing", () => {
        updateProgressToast("req", "Enviando mídia para o Telegram...");

        vi.advanceTimersByTime(2000);
        expect(elapsed()).toBe("");

        vi.advanceTimersByTime(10_000);
        expect(elapsed()).toContain("12");
    });

    it("stops counting once the toast is dismissed", () => {
        updateProgressToast("req", "Enviando mídia para o Telegram...");
        dismissProgressToast("req");
        vi.advanceTimersByTime(5000);

        expect(document.querySelector(".x2tg-toast--progress")).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("morphs the progress toast into the result toast in place", () => {
        updateProgressToast("req", "Enviando mídia para o Telegram...");
        const root = document.querySelector<HTMLElement>(".x2tg-toast--progress")!;

        expect(morphProgressToast("req", "Enviado para Canal A", "success")).toBe(true);
        expect(document.querySelector(".x2tg-toast--progress")).toBeNull();
        expect(document.querySelectorAll(".x2tg-toast")).toHaveLength(1);
        expect(root.classList.contains("x2tg-toast--success")).toBe(true);
        expect(root.textContent).toBe("Enviado para Canal A");
        expect(root.querySelector(".x2tg-toast__progress-track")).toBeNull();
        expect(morphProgressToast("req", "again", "success")).toBe(false);

        vi.advanceTimersByTime(4300);
        expect(document.querySelector(".x2tg-toast")).not.toBeNull();
        vi.advanceTimersByTime(2000);
        expect(document.querySelector(".x2tg-toast")).toBeNull();
    });

    it("falls back when there is no progress toast to morph", () => {
        expect(morphProgressToast("missing", "Enviado", "success")).toBe(false);
    });

    it("survives a progress-end dismissal that arrives right before the morph", () => {
        updateProgressToast("req", "Enviando mídia para o Telegram...");
        const root = document.querySelector<HTMLElement>(".x2tg-toast--progress")!;

        // SendJobRunner broadcasts SEND_PROGRESS_END before delivering SEND_POST_DONE.
        dismissProgressToast("req");
        expect(root.classList.contains("x2tg-toast--hide")).toBe(true);

        expect(morphProgressToast("req", "Enviado para Canal A", "success")).toBe(true);
        expect(root.classList.contains("x2tg-toast--hide")).toBe(false);

        vi.advanceTimersByTime(1000);
        expect(document.querySelector(".x2tg-toast")).toBe(root);
        expect(root.isConnected).toBe(true);

        vi.advanceTimersByTime(5000);
        expect(document.querySelector(".x2tg-toast")).toBe(root);

        vi.advanceTimersByTime(500);
        expect(document.querySelector(".x2tg-toast")).toBeNull();
    });
});
