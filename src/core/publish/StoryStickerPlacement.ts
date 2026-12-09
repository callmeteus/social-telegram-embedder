import {
    StoryStickerType,
    type StorySticker,
    type StoryStickerPlacement
} from "../types/Publish";
const CoordinatesPattern = /^-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?$/;

const TelegramPostPattern = /^https?:\/\/t\.me\/(?:c\/)?([A-Za-z0-9_]+)\/(\d+)\/?$/i;

/**
 * Extracts channel and message id from a t.me post link.
 *
 * @param link - t.me post link.
 * @returns Channel and message id, or null.
 */
function parseTelegramPostLink(link: string): { channel: string; messageId: number } | null {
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
 * @returns Coordinates, or null.
 */
function parseCoordinates(value: string): { latitude: number; longitude: number } | null {
    if (!CoordinatesPattern.test(value.trim())) {
        return null;
    }

    const [latitude, longitude] = value.split(",").map((part) => Number(part.trim()));

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return null;
    }

    return { latitude, longitude };
}

/**
 * Fractions the sticker center may reach inside the story canvas.
 */
export const StoryCanvasBounds = { min: 0.03, max: 0.97 };

/**
 * Visual guide the composer draws; users may leave it.
 */
export const StorySafeArea = { minX: 0.08, maxX: 0.92, minY: 0.14, maxY: 0.86 };

/**
 * Column the sticker snaps to.
 */
export const StorySnapX = 0.5;

/**
 * Rows the sticker snaps to.
 */
export const StorySnapYs = [0.2, 0.5, 0.78];

/**
 * Distance that triggers snapping.
 */
export const StorySnapThreshold = 0.05;

/**
 * Plain description of a Telegram media area, without importing mtcute here.
 */
export type TelegramStickerArea =
    | {
        kind: "url";
        url: string;
        x: number;
        y: number;
        w: number;
        h: number;
        rotation: number;
        radius: number;
    }
    | {
        kind: "venue";
        latitude: number;
        longitude: number;
        title: string;
        address: string;
        x: number;
        y: number;
        w: number;
        h: number;
        rotation: number;
        radius: number;
    }
    | {
        kind: "channel-post";
        channel: string;
        messageId: number;
        x: number;
        y: number;
        w: number;
        h: number;
        rotation: number;
        radius: number;
    };

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/**
 * Keeps the sticker center inside the canvas.
 *
 * @param placement - Sticker placement.
 * @returns Placement inside the canvas.
 */
export function clampToCanvas(placement: StoryStickerPlacement): StoryStickerPlacement {
    return {
        x: clamp(placement.x, StoryCanvasBounds.min, StoryCanvasBounds.max),
        y: clamp(placement.y, StoryCanvasBounds.min, StoryCanvasBounds.max)
    };
}

/**
 * Snaps the sticker to the guide lines when close enough, without blocking free positions.
 *
 * @param placement - Sticker placement.
 * @param threshold - Snap distance.
 */
export function snapPlacement(
    placement: StoryStickerPlacement,
    threshold: number = StorySnapThreshold
): { placement: StoryStickerPlacement; snappedX: boolean; snappedY: boolean } {
    const clamped = clampToCanvas(placement);
    const snappedX = Math.abs(clamped.x - StorySnapX) <= threshold;
    const targetY = StorySnapYs.reduce(
        (best, candidate) => Math.abs(clamped.y - candidate) < Math.abs(clamped.y - best) ? candidate : best,
        StorySnapYs[0]
    );
    const snappedY = Math.abs(clamped.y - targetY) <= threshold;

    return {
        placement: {
            x: snappedX ? StorySnapX : clamped.x,
            y: snappedY ? targetY : clamped.y
        },
        snappedX,
        snappedY
    };
}

/**
 * Normalizes an untrusted placement, accepting percentages or fractions.
 *
 * @param raw - Untrusted placement.
 * @returns Valid placement.
 */
export function normalizePlacement(raw: unknown): StoryStickerPlacement {
    if (!raw || typeof raw !== "object") {
        return { x: 0.5, y: 0.78 };
    }

    const value = raw as { x?: unknown; y?: unknown };
    const toFraction = (input: unknown, fallback: number): number => {
        if (typeof input !== "number" || !Number.isFinite(input)) {
            return fallback;
        }

        return input > 1 ? input / 100 : input;
    };

    return clampToCanvas({
        x: toFraction(value.x, 0.5),
        y: toFraction(value.y, 0.78)
    });
}

/**
 * Builds the Telegram media area for a sticker, or null when the data cannot be applied.
 *
 * @param sticker - Story sticker.
 * @returns Telegram area, or null when the data cannot be applied.
 */
export function toTelegramStickerArea(sticker: StorySticker): TelegramStickerArea | null {
    const placement = normalizePlacement(sticker.placement);
    const base = {
        x: placement.x * 100,
        y: placement.y * 100,
        w: 56,
        h: 11,
        rotation: 0,
        radius: 5
    };

    switch (sticker.type) {
        case StoryStickerType.LINK:
            return { kind: "url", url: sticker.value.trim(), ...base };
        case StoryStickerType.MENTION:
            return { kind: "url", url: `https://t.me/${sticker.value.replace(/^@/, "")}`, ...base };
        case StoryStickerType.HASHTAG:
            return {
                kind: "url",
                url: `https://t.me/search?q=${encodeURIComponent(sticker.value.replace(/^#/, ""))}`,
                ...base
            };
        case StoryStickerType.LOCATION: {
            const coordinates = parseCoordinates(sticker.value);

            if (!coordinates) {
                return null;
            }

            return {
                kind: "venue",
                latitude: coordinates.latitude,
                longitude: coordinates.longitude,
                title: sticker.title?.trim() ?? "",
                address: sticker.subtitle?.trim() ?? "",
                ...base,
                h: 14
            };
        }
        case StoryStickerType.TELEGRAM_POST: {
            const post = parseTelegramPostLink(sticker.value);

            if (!post) {
                return null;
            }

            return {
                kind: "channel-post",
                channel: post.channel,
                messageId: post.messageId,
                ...base,
                h: 14
            };
        }
        default:
            return null;
    }
}
