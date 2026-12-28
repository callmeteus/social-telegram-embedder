import { describe, expect, it } from "vitest";
import { guessFileExtension } from "../src/core/telegram/TelegramFileUtils";

describe("guessFileExtension", () => {
    it("recognizes Bluesky's @jpeg and @png URL suffixes even without a MIME type", () => {
        expect(guessFileExtension(
            "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc@jpeg", ""
        )).toBe("jpg");

        expect(guessFileExtension(
            "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc@png", ""
        )).toBe("png");
    });

    it("keeps MIME-based detection", () => {
        expect(guessFileExtension("https://cdn.bsky.app/img/x@jpeg", "image/jpeg")).toBe("jpg");
        expect(guessFileExtension("https://example.com/video", "video/mp4")).toBe("mp4");
    });

    it("falls back to bin for unknown shapes", () => {
        expect(guessFileExtension("https://example.com/file", "")).toBe("bin");
    });
});
