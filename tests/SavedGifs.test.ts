import type { tl } from "@mtcute/web";
import Long from "long";
import { describe, expect, it } from "vitest";
import { sentAnimationDocument, type SentMediaMessage } from "../src/background/telegram-user/SavedGifs";

const DocumentId = Long.fromNumber(123456);
const AccessHash = Long.fromNumber(987654);
const FileReference = new Uint8Array([1, 2, 3]);

function documentMessage(): SentMediaMessage {
    const document: tl.RawDocument = {
        _: "document",
        id: DocumentId,
        accessHash: AccessHash,
        fileReference: FileReference,
        date: 1_700_000_000,
        mimeType: "video/mp4",
        size: 2048,
        dcId: 2,
        attributes: [{ _: "documentAttributeAnimated" }]
    };

    return {
        _: "message",
        media: {
            _: "messageMediaDocument",
            video: true,
            document
        }
    };
}

describe("sentAnimationDocument", () => {
    it("returns the input document of a sent GIF so it can be unsaved", () => {
        expect(sentAnimationDocument("gif", documentMessage())).toEqual({
            _: "inputDocument",
            id: DocumentId,
            accessHash: AccessHash,
            fileReference: FileReference
        });
    });

    it("ignores videos sent as regular videos and messages without a document", () => {
        expect(sentAnimationDocument("video", documentMessage())).toBeNull();
        expect(sentAnimationDocument("gif", {
            _: "message",
            media: { _: "messageMediaPhoto" }
        })).toBeNull();
        expect(sentAnimationDocument("gif", { _: "messageService" })).toBeNull();
    });
});
