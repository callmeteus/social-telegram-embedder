import { escapeTelegramHtml } from "./SocialCaption";

/**
 * Telegram's hard limit for a photo/video caption, in visible characters.
 */
export const TelegramCaptionLimit = 1024;

const BLOCK_END_PATTERN = /<\/(?:div|p|li|h[1-6])\s*>/gi;
const LINE_BREAK_PATTERN = /<br\s*\/?>/gi;
const DROPPED_BLOCK_PATTERN = /<(script|style|noscript|template|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const DROPPED_TAG_PATTERN = /<(?:script|style|noscript|template|iframe|object|embed)\b[^>]*\/?>/gi;
const TAG_TOKEN_PATTERN = /(<[^>]*>)/;
const ANY_TAG_PATTERN = /<[^>]*>/g;

/**
 * Tags Telegram renders, normalized to lowercase names.
 */
type InlineTagName = "b" | "i" | "u" | "s" | "code" | "pre" | "blockquote" | "tg-spoiler" | "a";

/**
 * One normalized opening or closing tag.
 */
interface InlineTag {
    name: InlineTagName;
    open: boolean;
    html: string;
}

const ALIASES: Record<string, InlineTagName> = {
    b: "b",
    strong: "b",
    i: "i",
    em: "i",
    u: "u",
    ins: "u",
    s: "s",
    strike: "s",
    del: "s",
    code: "code",
    pre: "pre",
    blockquote: "blockquote",
    "tg-spoiler": "tg-spoiler"
};

function closingHtml(name: InlineTagName): string {
    return name === "a" ? "</a>" : `</${name}>`;
}

/**
 * Normalizes a tag Telegram understands, or null when it must be dropped.
 *
 * @param token - Tag token.
 * @returns Normalized tag, or null when it must be dropped.
 */
export function normalizeInlineTag(token: string): InlineTag | null {
    const raw = token.trim();

    if (!raw.startsWith("<")) {
        return null;
    }

    const lower = raw.toLowerCase();

    if (lower.startsWith("<a ")) {
        const href = raw.match(/href\s*=\s*"([^"]*)"/i)?.[1];

        return href && /^https?:\/\//i.test(href)
            ? { name: "a", open: true, html: `<a href="${href}">` }
            : null;
    }

    if (lower === "</a>") {
        return { name: "a", open: false, html: "</a>" };
    }

    if (lower.startsWith("<span")) {
        return /tg-spoiler/i.test(raw)
            ? { name: "tg-spoiler", open: true, html: "<tg-spoiler>" }
            : null;
    }

    if (lower === "</span>") {
        return { name: "tg-spoiler", open: false, html: "</tg-spoiler>" };
    }

    const close = lower.match(/^<\/([a-z-]+)\s*>$/);

    if (close) {
        const name = ALIASES[close[1]];

        return name ? { name, open: false, html: closingHtml(name) } : null;
    }

    const open = lower.match(/^<([a-z-]+)(\s[^>]*)?>$/);

    if (!open) {
        return null;
    }

    const name = ALIASES[open[1]];

    if (!name) {
        return null;
    }

    if (name === "tg-spoiler") {
        return { name, open: true, html: "<tg-spoiler>" };
    }

    return { name, open: true, html: `<${name}>` };
}

/**
 * Keeps the caption HTML Telegram understands, dropping everything else.
 * Allowed: bold, italic, underline, strikethrough, spoiler, code, pre,
 * blockquote, http links and line breaks.
 *
 * @param html - Caption HTML.
 * @param maxLength - Maximum visible length.
 * @returns Sanitized caption HTML.
 */
export function sanitizeCaptionHtml(html: string, maxLength: number = TelegramCaptionLimit): string {
    if (!html) {
        return "";
    }

    const flattened = html
        .replace(DROPPED_BLOCK_PATTERN, "")
        .replace(DROPPED_TAG_PATTERN, "")
        .replace(LINE_BREAK_PATTERN, "\n")
        .replace(BLOCK_END_PATTERN, "\n");

    return truncateCaptionHtml(balanceInlineTags(flattened), maxLength);
}

/**
 * Truncates caption HTML to a visible length, never cutting inside a tag.
 *
 * @param html - Caption HTML.
 * @param maxLength - Maximum visible length.
 * @returns Truncated caption HTML.
 */
export function truncateCaptionHtml(html: string, maxLength: number = TelegramCaptionLimit): string {
    if (maxLength <= 0) {
        return "";
    }

    const tokens = html.split(TAG_TOKEN_PATTERN);
    const openTags: InlineTagName[] = [];
    let visible = 0;
    let output = "";

    for (const token of tokens) {
        if (!token) {
            continue;
        }

        if (token.startsWith("<")) {
            const tag = normalizeInlineTag(token);

            if (!tag) {
                continue;
            }

            if (tag.open) {
                openTags.push(tag.name);
                output += tag.html;
            } else if (openTags[openTags.length - 1] === tag.name) {
                openTags.pop();
                output += tag.html;
            }

            continue;
        }

        const remaining = maxLength - visible;

        if (remaining <= 0) {
            break;
        }

        const text = decodeCaptionText(token.replace(ANY_TAG_PATTERN, ""));
        const kept = text.slice(0, remaining);

        visible += kept.length;
        output += escapeTelegramHtml(kept);

        if (kept.length < text.length) {
            break;
        }
    }

    while (openTags.length > 0) {
        const name = openTags.pop();

        if (name) {
            output += closingHtml(name);
        }
    }

    return output.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Drops unknown tags and unbalanced inline ranges.
 */
function balanceInlineTags(html: string): string {
    const tokens = html.split(TAG_TOKEN_PATTERN);
    const openTags: InlineTagName[] = [];
    let output = "";

    for (const token of tokens) {
        if (!token) {
            continue;
        }

        if (!token.startsWith("<")) {
            output += token;
            continue;
        }

        const tag = normalizeInlineTag(token);

        if (!tag) {
            continue;
        }

        if (tag.open) {
            openTags.push(tag.name);
            output += tag.html;
            continue;
        }

        if (openTags[openTags.length - 1] === tag.name) {
            openTags.pop();
            output += tag.html;
        }
    }

    while (openTags.length > 0) {
        const name = openTags.pop();

        if (name) {
            output += closingHtml(name);
        }
    }

    return output;
}

const ENTITY_PATTERN = /&(amp|lt|gt|quot|#39);/g;
const ENTITIES: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": "\"",
    "&#39;": "'"
};

/**
 * Turns escaped caption text back into plain text (for rendering in the editor).
 *
 * @param value - Escaped caption text.
 * @returns Plain text.
 */
export function decodeCaptionText(value: string): string {
    return value.replace(ENTITY_PATTERN, (entity) => ENTITIES[entity] ?? entity);
}
