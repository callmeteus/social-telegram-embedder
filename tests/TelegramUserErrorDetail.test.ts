import { describe, expect, it } from "vitest";
import {
    classifyTelegramUserError,
    describeRawTelegramError
} from "../src/core/telegram-user/Errors";
import { TelegramUserErrorCode } from "../src/core/telegram-user/SessionTypes";

describe("describeRawTelegramError", () => {
    it("returns the raw error text on a single line", () => {
        expect(describeRawTelegramError({ text: "MEDIA_INVALID\nline two" }))
            .toBe("MEDIA_INVALID line two");
    });

    it("falls back to the message field", () => {
        expect(describeRawTelegramError(new Error("CONNECTION_BROKEN: x"))).toBe("CONNECTION_BROKEN: x");
    });

    it("truncates long errors", () => {
        const long = "X".repeat(140);

        expect(describeRawTelegramError({ text: long })).toBe(`${"X".repeat(100)}...`);
    });

    it("returns empty for unknown shapes", () => {
        expect(describeRawTelegramError(undefined)).toBe("");
        expect(describeRawTelegramError(42)).toBe("");
    });
});

describe("classifyTelegramUserError", () => {
    it("keeps unclassified errors in the UNKNOWN category", () => {
        expect(classifyTelegramUserError({ text: "MEDIA_INVALID" }).code)
            .toBe(TelegramUserErrorCode.UNKNOWN);
    });
});
