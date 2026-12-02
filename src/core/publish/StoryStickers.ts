import {
    PublishChannelId,
    StoryStickerType,
    type StorySticker
} from "../types/Publish";
import { getPublishChannel } from "./PublishChannels";

/**
 * Editable field of a sticker row.
 */
export interface StoryStickerField {
    key: "title" | "value" | "subtitle";
    placeholderKey: string;
    required: boolean;
}

/**
 * Result of validating one sticker.
 */
export interface StoryStickerValidation {
    ok: boolean;
    reason?: string;
}

const HandlePattern = /^@?[A-Za-z0-9_.]{2,64}$/;
const HashtagPattern = /^#?[\p{L}\p{N}_]{1,64}$/u;
const CoordinatesPattern = /^-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?$/;
const TelegramPostPattern = /^https?:\/\/t\.me\/(?:c\/)?([A-Za-z0-9_]+)\/(\d+)\/?$/i;

/**
 * Sticker types the channel accepts.
 *
 * @param channelId - Channel identifier.
 * @returns Sticker types the channel accepts.
 */
export function supportedStoryStickers(channelId: PublishChannelId): StoryStickerType[] {
    return getPublishChannel(channelId).storyStickers.types;
}

/**
 * Maximum number of stickers on the channel story.
 *
 * @param channelId - Channel identifier.
 * @returns Maximum number of stickers.
 */
export function maxStoryStickers(channelId: PublishChannelId): number {
    return getPublishChannel(channelId).storyStickers.max;
}

/**
 * Editable fields of a sticker type.
 *
 * @param type - Sticker type.
 * @returns Editable fields of the type.
 */
export function fieldsForSticker(type: StoryStickerType): StoryStickerField[] {
    switch (type) {
        case StoryStickerType.LINK:
            return [
                { key: "title", placeholderKey: "composerStickerTitle", required: false },
                { key: "value", placeholderKey: "composerStickerUrl", required: true }
            ];
        case StoryStickerType.MENTION:
            return [{ key: "value", placeholderKey: "composerStickerMention", required: true }];
        case StoryStickerType.HASHTAG:
            return [{ key: "value", placeholderKey: "composerStickerHashtag", required: true }];
        case StoryStickerType.LOCATION:
            return [
                { key: "title", placeholderKey: "composerStickerPlace", required: true },
                { key: "subtitle", placeholderKey: "composerStickerAddress", required: false },
                { key: "value", placeholderKey: "composerStickerCoordinates", required: false }
            ];
        default:
            return [{ key: "value", placeholderKey: "composerStickerTelegramPost", required: true }];
    }
}

/**
 * Creates a sticker with sensible defaults.
 *
 * @param type - Sticker type.
 * @param id - Stable sticker id.
 * @returns New sticker with defaults.
 */
export function createStorySticker(type: StoryStickerType, id: string = type): StorySticker {
    switch (type) {
        case StoryStickerType.MENTION:
            return { id, type, value: "@", placement: { x: 0.5, y: 0.5 } };
        case StoryStickerType.HASHTAG:
            return { id, type, value: "#", placement: { x: 0.5, y: 0.5 } };
        case StoryStickerType.LOCATION:
            return {
                id,
                type,
                title: "",
                value: "",
                subtitle: "",
                placement: { x: 0.5, y: 0.5 }
            };
        case StoryStickerType.TELEGRAM_POST:
            return { id, type, value: "", placement: { x: 0.5, y: 0.5 } };
        default:
            return {
                id,
                type,
                title: "",
                value: "https://",
                placement: { x: 0.5, y: 0.78 }
            };
    }
}

/**
 * Text drawn on the sticker chip and in the preview.
 *
 * @param sticker - Story sticker.
 * @returns Text drawn on the sticker.
 */
export function storyStickerText(sticker: StorySticker): string {
    const title = sticker.title?.trim() ?? "";

    if (sticker.type === StoryStickerType.LINK) {
        if (title) {
            return title;
        }

        try {
            return new URL(sticker.value).hostname.replace(/^www\./, "");
        } catch {
            return sticker.value.trim() || "link";
        }
    }

    if (sticker.type === StoryStickerType.LOCATION) {
        return title || sticker.subtitle?.trim() || "Local";
    }

    if (sticker.type === StoryStickerType.TELEGRAM_POST) {
        return title || "Post do Telegram";
    }

    return sticker.value.trim() || sticker.title?.trim() || "";
}

/**
 * Validates one sticker for a channel.
 *
 * @param channelId - Channel identifier.
 * @param sticker - Story sticker.
 * @returns Validation result with the failure reason.
 */
export function validateStorySticker(channelId: PublishChannelId, sticker: StorySticker): StoryStickerValidation {
    if (!supportedStoryStickers(channelId).includes(sticker.type)) {
        return { ok: false, reason: "composerStickerUnsupported" };
    }

    switch (sticker.type) {
        case StoryStickerType.LINK:
            return isHttpsUrl(sticker.value)
                ? { ok: true }
                : { ok: false, reason: "composerStickerInvalidUrl" };
        case StoryStickerType.MENTION:
            return HandlePattern.test(sticker.value.trim())
                ? { ok: true }
                : { ok: false, reason: "composerStickerInvalidMention" };
        case StoryStickerType.HASHTAG:
            return HashtagPattern.test(sticker.value.trim())
                ? { ok: true }
                : { ok: false, reason: "composerStickerInvalidHashtag" };
        case StoryStickerType.LOCATION:
            if (!sticker.title?.trim()) {
                return { ok: false, reason: "composerStickerMissingPlace" };
            }

            return !sticker.value.trim() || CoordinatesPattern.test(sticker.value.trim())
                ? { ok: true }
                : { ok: false, reason: "composerStickerInvalidCoordinates" };
        case StoryStickerType.TELEGRAM_POST:
            return TelegramPostPattern.test(sticker.value.trim())
                ? { ok: true }
                : { ok: false, reason: "composerStickerInvalidTelegramPost" };
        default:
            return { ok: false, reason: "composerStickerUnsupported" };
    }
}

/**
 * Extracts channel and message id from a t.me post link.
 *
 * @param link - t.me post link.
 */
export function parseTelegramPostLink(link: string): { channel: string; messageId: number } | null {
    const match = link.trim().match(TelegramPostPattern);

    if (!match) {
        return null;
    }

    return {
        channel: match[1],
        messageId: Number(match[2])
    };
}

/**
 * Parses "lat,lng" coordinates.
 *
 * @param value - lat,lng text.
 */
export function parseCoordinates(value: string): { latitude: number; longitude: number } | null {
    if (!CoordinatesPattern.test(value.trim())) {
        return null;
    }

    const [latitude, longitude] = value.split(",").map((part) => Number(part.trim()));

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return null;
    }

    return { latitude, longitude };
}

function isHttpsUrl(value: string): boolean {
    try {
        return new URL(value.trim()).protocol === "https:";
    } catch {
        return false;
    }
}
