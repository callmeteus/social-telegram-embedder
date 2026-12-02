import {
    PublishKind,
    type OutboundPost,
    type PublishChannelProfile
} from "../types/Publish";
import { SocialNetworkId } from "../types/SocialNetwork";
import { sanitizeCaptionHtml } from "../telegram/CaptionHtml";
import {
    capHashtags,
    extractHashtags,
    extractLinks,
    stripMarkdown,
    toPlainText,
    toTelegramCaptionHtml,
    truncateAtWord
} from "./CaptionFormat";

/**
 * Kinds of automatic change applied to a channel text.
 */
export type AdaptationChangeId =
    | "markdown-kept"
    | "markdown-removed"
    | "link-kept"
    | "link-moved-to-comment"
    | "link-removed"
    | "truncated"
    | "hashtags-capped"
    | "hashtags-removed";

/**
 * One change applied while adapting the shared text.
 */
export interface AdaptationChange {
    id: AdaptationChangeId;
    detail?: string;
}

/**
 * Text prepared for one channel, with what changed and any pending comment.
 */
export interface AdaptedContent {
    text: string;
    /**
     * Telegram-ready HTML; only set for Telegram channels.
     */
    captionHtml?: string;
    /**
     * Text to post as the first comment on channels that move links there.
     */
    comment?: string;
    changes: AdaptationChange[];
}

const LINK_TRAILING_PATTERN = /[ \t]*https?:\/\/\S+[ \t]*/gi;

/**
 * Removes links from the text, leaving the remaining sentences readable.
 */
function removeLinks(text: string): string {
    return text
        .replace(LINK_TRAILING_PATTERN, " ")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Removes hashtags from the text.
 */
function removeHashtags(text: string): string {
    return text
        .replace(/#[\p{L}\p{N}_]+/gu, "")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]+\n/g, "\n")
        .trim();
}

/**
 * Adapts the shared text to one channel, mirroring the rules in PublishChannels.
 *
 * @param channel - Channel profile.
 * @param content - Shared text and media.
 * @returns Adapted text, changes and any pending comment.
 */
export function adaptContentForChannel(
    channel: PublishChannelProfile,
    content: OutboundPost
): AdaptedContent {
    const original = content.captionHtml ? toPlainText(content.captionHtml) : (content.text ?? "");
    const links = extractLinks(original);
    const hashtags = extractHashtags(original);
    const changes: AdaptationChange[] = [];

    if (channel.network === SocialNetworkId.TELEGRAM) {
        changes.push({ id: "markdown-kept" });
        changes.push({ id: links.length > 0 ? "link-kept" : "link-kept" });

        if (hashtags.length > 0) {
            changes.push({ id: "hashtags-capped", detail: String(hashtags.length) });
        }

        return {
            text: original,
            captionHtml: content.captionHtml
                ? sanitizeCaptionHtml(content.captionHtml)
                : toTelegramCaptionHtml(original),
            changes
        };
    }

    let text = stripMarkdown(original);

    changes.push({ id: "markdown-removed" });

    if (channel.kind === PublishKind.STORY) {
        if (links.length > 0) {
            text = removeLinks(text);
            changes.push({ id: "link-removed" });
        }

        if (hashtags.length > 0) {
            text = removeHashtags(text);
            changes.push({ id: "hashtags-removed" });
        }

        const truncated = truncateAtWord(text, channel.captionLimit);

        if (truncated !== text) {
            changes.push({ id: "truncated", detail: String(channel.captionLimit) });
        }

        return { text: truncated, changes };
    }

    if (channel.linkPolicy === "reach-penalty") {
        if (links.length > 0) {
            text = removeLinks(text);
            changes.push({ id: "link-moved-to-comment", detail: links.join(" ") });
        }

        const capped = capHashtags(text, channel.hashtagRange.max);

        if (capped !== text) {
            changes.push({ id: "hashtags-capped" });
        }

        return {
            text: capped,
            comment: links.length > 0 ? links.join(" ") : undefined,
            changes
        };
    }

    if (channel.linkPolicy === "not-clickable") {
        if (links.length > 0) {
            text = `${removeLinks(text)}\n\nLink na bio.`.trim();
            changes.push({ id: "link-removed" });
        } else {
            changes.push({ id: "link-kept" });
        }
    } else {
        changes.push({ id: "link-kept" });
    }

    const capped = capHashtags(text, channel.hashtagRange.max);

    if (capped !== text) {
        changes.push({ id: "hashtags-capped" });
    }

    const truncated = truncateAtWord(capped, channel.captionLimit);

    if (truncated !== capped) {
        changes.push({ id: "truncated", detail: String(channel.captionLimit) });
    }

    return { text: truncated, changes };
}
