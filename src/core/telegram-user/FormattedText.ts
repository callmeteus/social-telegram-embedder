/**
 * Range of a formatting entity in UTF-16 offsets, as MTProto expects.
 */
export interface FormattedTextRange {
    offset: number;
    length: number;
}

/**
 * Range of a text link.
 */
export interface FormattedTextLink extends FormattedTextRange {
    url: string;
}

/**
 * Plain text plus the formatting ranges Telegram renders.
 */
export interface FormattedText {
    text: string;
    bold: FormattedTextRange[];
    italic?: FormattedTextRange[];
    underline?: FormattedTextRange[];
    strike?: FormattedTextRange[];
    spoiler?: FormattedTextRange[];
    code?: FormattedTextRange[];
    pre?: FormattedTextRange[];
    blockquote?: FormattedTextRange[];
    links?: FormattedTextLink[];
}

const HTML_ENTITIES: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": "\"",
    "&#39;": "'"
};

interface OpenRange {
    name: string;
    start: number;
    url?: string;
}

/**
 * Converts the caption HTML produced for the Bot API into plain text with formatting ranges.
 * Unknown tags are stripped.
 *
 * @param html - Caption HTML.
 * @returns Plain text with formatting ranges.
 */
export function telegramHtmlToFormattedText(html: string): FormattedText {
    const result: FormattedText = {
        text: "",
        bold: []
    };
    const stack: OpenRange[] = [];
    const tokens = html.split(/(<\/?[a-z-]+[^>]*>)/i);

    const emit = (range: OpenRange): void => {
        const length = result.text.length - range.start;

        if (length <= 0) {
            return;
        }

        const value = { offset: range.start, length };

        switch (range.name) {
            case "b":
                result.bold.push(value);
                return;
            case "i":
                (result.italic ??= []).push(value);
                return;
            case "u":
                (result.underline ??= []).push(value);
                return;
            case "s":
                (result.strike ??= []).push(value);
                return;
            case "tg-spoiler":
                (result.spoiler ??= []).push(value);
                return;
            case "code":
                (result.code ??= []).push(value);
                return;
            case "pre":
                (result.pre ??= []).push(value);
                return;
            case "blockquote":
                (result.blockquote ??= []).push(value);
                return;
            case "a":
                (result.links ??= []).push({ ...value, url: range.url ?? "" });
                return;
            default:
        }
    };

    for (const token of tokens) {
        if (!token) {
            continue;
        }

        if (!token.startsWith("<")) {
            result.text += token.replace(/&(amp|lt|gt|quot|#39);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
            continue;
        }

        const lower = token.toLowerCase();

        if (lower.startsWith("</")) {
            const name = normalizeName(lower.slice(2, -1).trim());

            if (name && stack[stack.length - 1]?.name === name) {
                emit(stack.pop() as OpenRange);
            }

            continue;
        }

        const name = normalizeName(lower.slice(1, -1).split(/\s+/)[0]);

        if (!name) {
            continue;
        }

        const url = name === "a" ? token.match(/href\s*=\s*"([^"]*)"/i)?.[1] : undefined;

        if (name === "a" && !url) {
            continue;
        }

        stack.push({ name, start: result.text.length, url });
    }

    while (stack.length > 0) {
        emit(stack.pop() as OpenRange);
    }

    return result;
}

function normalizeName(raw: string): string | null {
    switch (raw) {
        case "b":
        case "strong":
            return "b";
        case "i":
        case "em":
            return "i";
        case "u":
        case "ins":
            return "u";
        case "s":
        case "strike":
        case "del":
            return "s";
        case "code":
            return "code";
        case "pre":
            return "pre";
        case "blockquote":
            return "blockquote";
        case "tg-spoiler":
            return "tg-spoiler";
        case "a":
            return "a";
        case "span":
            return "tg-spoiler";
        default:
            return null;
    }
}
