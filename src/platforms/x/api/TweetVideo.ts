/**
 * Telegram Bot API upload limit for sendVideo.
 */
export const TELEGRAM_BOT_MAX_VIDEO_BYTES = 50 * 1024 * 1024;
/**
 * Twitter VBR streams are often smaller than peak bitrate * duration.
 */
const TWITTER_VIDEO_SIZE_ESTIMATE_FACTOR = 0.55;

/**
 * One selectable video variant of a tweet.
 */
export interface TweetVideoFormat {
    url?: string;
    bitrate?: number;
    container?: string;
    codec?: string;
}

/**
 * Video source description used to pick a Telegram-safe variant.
 */
export interface TweetVideoSource {
    url?: string;
    duration?: number;
    formats?: TweetVideoFormat[];
}

/**
 * Picks the highest-quality MP4 variant that should fit Telegram bot upload limits.
 *
 * @param source - Source.
 * @returns The value, or null when unavailable.
 */
export function pickTelegramSafeVideoUrl(source: TweetVideoSource): string | null {
    const mp4Formats = (source.formats ?? [])
        .filter((format) => format.container === "mp4" && format.url && typeof format.bitrate === "number")
        .sort((left, right) => (right.bitrate ?? 0) - (left.bitrate ?? 0));

    if (mp4Formats.length === 0) {
        return source.url ?? null;
    }

    const durationSeconds = source.duration ?? 0;

    if (durationSeconds > 0) {
        for (const format of mp4Formats) {
            const estimatedBytes = estimateTwitterVideoBytes(format.bitrate ?? 0, durationSeconds);

            if (estimatedBytes <= TELEGRAM_BOT_MAX_VIDEO_BYTES) {
                return format.url ?? null;
            }
        }
    }

    const lowestBitrateFormat = mp4Formats[mp4Formats.length - 1];

    return lowestBitrateFormat.url ?? source.url ?? null;
}

function estimateTwitterVideoBytes(bitrate: number, durationSeconds: number): number {
    return (bitrate * durationSeconds / 8) * TWITTER_VIDEO_SIZE_ESTIMATE_FACTOR;
}
