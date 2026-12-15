import { describe, expect, it } from "vitest";
import { checkForUpdate, compareVersions } from "../src/core/update/UpdateCheck";

describe("compareVersions", () => {
    it("detects a newer minor version", () => {
        expect(compareVersions("1.9.0", "1.8.0")).toBeGreaterThan(0);
        expect(compareVersions("1.8.0", "1.9.0")).toBeLessThan(0);
    });

    it("treats a leading v as insignificant", () => {
        expect(compareVersions("v1.8.0", "1.8")).toBe(0);
    });

    it("compares patch segments numerically", () => {
        expect(compareVersions("1.8.10", "1.8.9")).toBeGreaterThan(0);
    });
});

describe("checkForUpdate", () => {
    it("reports an update when the published version is newer", async () => {
        const status = await checkForUpdate("1.8.0", async () => ({
            latestVersion: "1.9.0",
            releaseUrl: "https://github.com/callmeteus/social-telegram-embedder/releases/tag/v1.9.0"
        }));

        expect(status.updateAvailable).toBe(true);
        expect(status.latestVersion).toBe("1.9.0");
    });

    it("reports no update when the installed version is current", async () => {
        const status = await checkForUpdate("1.9.0", async () => ({
            latestVersion: "1.9.0",
            releaseUrl: null
        }));

        expect(status.updateAvailable).toBe(false);
    });

    it("reports no update when the check fails", async () => {
        const status = await checkForUpdate("1.8.0", async () => null);

        expect(status.updateAvailable).toBe(false);
        expect(status.latestVersion).toBeNull();
    });
});
