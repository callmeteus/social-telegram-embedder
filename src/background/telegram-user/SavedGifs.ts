import type { tl } from "@mtcute/web";
import type { OutgoingMediaFile } from "../../core/telegram-user/TelegramUserClient";

/**
 * Minimal message shape needed to find the document of a sent animation.
 */
export interface SentMediaMessage {
    readonly _: string;
    readonly media?: tl.TypeMessageMedia;
}

/**
 * Returns the input document of an animation just sent by the account, so it can be removed from saved GIFs.
 *
 * Telegram automatically adds uploaded animations to the user's saved GIFs list and offers no flag to skip
 * that, so the caller unsaves the sent document with messages.saveGif.
 *
 * @param kind - Kind of the media file that was sent.
 * @param raw - Raw message returned by the send call.
 * @returns Input document to unsave, or null when the send was not an animation document.
 */
export function sentAnimationDocument(
    kind: OutgoingMediaFile["kind"],
    raw: SentMediaMessage
): tl.RawInputDocument | null {
    if (kind !== "gif" || raw._ !== "message") {
        return null;
    }

    return inputDocumentFromMedia(raw.media);
}

function inputDocumentFromMedia(media: tl.TypeMessageMedia | undefined): tl.RawInputDocument | null {
    if (media?._ !== "messageMediaDocument" || media.document?._ !== "document") {
        return null;
    }

    return {
        _: "inputDocument",
        id: media.document.id,
        accessHash: media.document.accessHash,
        fileReference: media.document.fileReference
    };
}
