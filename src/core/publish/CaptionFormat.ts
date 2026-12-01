import { decodeCaptionText } from "../telegram/CaptionHtml";

const TAG_PATTERN = /<[^>]*>/g;
const HASHTAG_PATTERN = /#[\p{L}\p{N}_]+/gu;
const LINK_PATTERN = /https?:\/\/[^\s<>"']+/gi;

/**
 * Removes markdown markers from plain text.
 */
export function stripMarkdown(text: string): string {
    return text
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/\*([^*\n]+)\*/g, "$1")
        .replace(/_([^_\n]+)_/g, "$1")
        .replace(/^#{1,6}\s+/gm, "");
}

/**
 * Converts Telegram caption HTML into plain text.
 */
export function toPlainText(html: string): string {
    const withBreaks = html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(?:div|p|li|h[1-6]|blockquote)\s*>/gi, "\n")
        .replace(TAG_PATTERN, "");

    return decodeCaptionText(withBreaks).replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Counts visible characters, ignoring whitespace runs at the edges.
 */
export function countVisibleChars(text: string): number {
    return text.trim().length;
}

/**
 * Truncates text at a word boundary, adding an ellipsis when it cuts.
 */
export function truncateAtWord(text: string, max: number): string {
    const trimmed = text.trim();

    if (trimmed.length <= max) {
        return trimmed;
    }

    const slice = trimmed.slice(0, Math.max(0, max - 1));
    const lastSpace = slice.lastIndexOf(" ");
    const cut = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;

    return `${cut.trimEnd()}…`;
}

/**
 * Keeps at most `max` hashtags, dropping the extras.
 */
export function capHashtags(text: string, max: number): string {
    let seen = 0;

    return text.replace(HASHTAG_PATTERN, (hashtag) => {
        seen += 1;

        return seen <= max ? hashtag : "";
    }).replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").trim();
}

/**
 * Lists hashtags found in the text.
 */
export function extractHashtags(text: string): string[] {
    return text.match(HASHTAG_PATTERN) ?? [];
}

/**
 * Lists http and https links found in the text.
 */
export function extractLinks(text: string): string[] {
    return text.match(LINK_PATTERN) ?? [];
}

/**
 * Escapes text and converts markdown bold into Telegram `<b>` tags.
 */
export function toTelegramCaptionHtml(text: string): string {
    const escaped = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    return escaped
        .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
        .replace(/__([^_]+)__/g, "<b>$1</b>");
}
