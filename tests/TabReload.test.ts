import { afterEach, describe, expect, it, vi } from "vitest";
import { reloadMatchingTabs } from "../src/background/TabReload";

function stubChromeTabs(queryResult: unknown[], reloadError?: Error): void {
    vi.stubGlobal("chrome", {
        tabs: {
            query: vi.fn().mockResolvedValue(queryResult),
            reload: reloadError
                ? vi.fn().mockRejectedValue(reloadError)
                : vi.fn().mockResolvedValue(undefined)
        }
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("reloadMatchingTabs", () => {
    it("reloads every open tab that matches the content script sites", async () => {
        stubChromeTabs([{ id: 1 }, { id: 2 }, { id: undefined }]);

        const count = await reloadMatchingTabs();

        expect(count).toBe(2);
        expect(chrome.tabs.reload).toHaveBeenCalledWith(1);
        expect(chrome.tabs.reload).toHaveBeenCalledWith(2);
    });

    it("counts tabs that fail to reload as skipped", async () => {
        stubChromeTabs([{ id: 5 }], new Error("tab discarded"));

        const count = await reloadMatchingTabs();

        expect(count).toBe(0);
    });

    it("returns zero when listing tabs fails", async () => {
        vi.stubGlobal("chrome", {
            tabs: {
                query: vi.fn().mockRejectedValue(new Error("no tabs permission")),
                reload: vi.fn()
            }
        });

        expect(await reloadMatchingTabs()).toBe(0);
    });
});
