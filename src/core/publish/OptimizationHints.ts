import {
    PublishChannelId,
    PublishKind,
    type OutboundPost,
    type PublishChannelProfile,
    type StorySticker
} from "../types/Publish";
import { countVisibleChars, extractHashtags, extractLinks } from "./CaptionFormat";
import { requiresManualAudience } from "./PrivacyOptions";
import { validateStorySticker } from "./StoryStickers";
import { PublishPrivacy } from "../types/Publish";

/**
 * Visual weight of a hint.
 */
export type HintSeverity = "info" | "warning" | "error";

/**
 * One piece of guidance for a channel.
 */
export interface OptimizationHint {
    id: string;
    severity: HintSeverity;
    messageKey: string;
    params?: string[];
}

/**
 * Input used to collect hints.
 */
export interface HintInput {
    channel: PublishChannelProfile;
    content: OutboundPost;
    privacy?: PublishPrivacy;
    stickers?: StorySticker[];
}

/**
 * Collects hints for one channel, including blocking errors.
 *
 * @param input - Channel, content, audience and stickers.
 * @returns Hints for the channel.
 */
export function collectOptimizationHints(input: HintInput): OptimizationHint[] {
    const { channel, content } = input;
    const hints: OptimizationHint[] = [];
    const text = content.text ?? "";
    const length = countVisibleChars(text);
    const links = extractLinks(text);
    const hashtags = extractHashtags(text);
    const mediaCount = content.media.length;

    if (length > channel.captionLimit) {
        hints.push({
            id: "too-long",
            severity: "error",
            messageKey: "composerHintTooLong",
            params: [String(channel.captionLimit)]
        });
    } else if (length > channel.captionLimit * 0.9) {
        hints.push({
            id: "near-limit",
            severity: "warning",
            messageKey: "composerHintNearLimit",
            params: [String(channel.captionLimit)]
        });
    }

    if (!channel.supportsMarkdown && /\*\*|__|^#{1,6}\s/m.test(text)) {
        hints.push({
            id: "markdown",
            severity: "warning",
            messageKey: "composerHintMarkdown"
        });
    }

    if (links.length > 0 && channel.linkPolicy === "reach-penalty") {
        hints.push({
            id: "link-reach",
            severity: "warning",
            messageKey: "composerHintLinkReach"
        });
    }

    if (links.length > 0 && channel.linkPolicy === "not-clickable") {
        hints.push({
            id: "link-not-clickable",
            severity: "warning",
            messageKey: "composerHintLinkNotClickable"
        });
    }

    if (channel.kind === PublishKind.FEED && hashtags.length > 0) {
        const { min, max } = channel.hashtagRange;

        if (hashtags.length < min || hashtags.length > max) {
            hints.push({
                id: "hashtags",
                severity: "warning",
                messageKey: "composerHintHashtags",
                params: [String(min), String(max)]
            });
        }
    }

    if (channel.kind === PublishKind.STORY && channel.media.exact !== undefined && mediaCount !== channel.media.exact) {
        hints.push({
            id: "story-media",
            severity: "error",
            messageKey: "composerHintStoryMedia",
            params: [String(channel.media.exact)]
        });
    }

    if (channel.media.requiresMedia && mediaCount === 0) {
        hints.push({
            id: "needs-media",
            severity: "error",
            messageKey: "composerHintNeedsMedia"
        });
    }

    if (mediaCount > channel.media.max) {
        hints.push({
            id: "too-many-media",
            severity: "error",
            messageKey: "composerHintTooManyMedia",
            params: [String(channel.media.max)]
        });
    }

    if (input.privacy && requiresManualAudience(input.privacy)) {
        hints.push({
            id: "manual-audience",
            severity: "warning",
            messageKey: "composerHintManualAudience"
        });
    }

    for (const sticker of input.stickers ?? []) {
        const validation = validateStorySticker(channel.id, sticker);

        if (!validation.ok && validation.reason) {
            hints.push({
                id: `sticker-${sticker.id}`,
                severity: "error",
                messageKey: validation.reason
            });
        }
    }

    if (channel.id === PublishChannelId.TELEGRAM_FEED || channel.id === PublishChannelId.TELEGRAM_STORY) {
        hints.push({
            id: "telegram-good",
            severity: "info",
            messageKey: "composerHintTelegramGood"
        });
    }

    return hints;
}

/**
 * True when at least one hint blocks publishing the channel.
 *
 * @param hints - Hints to inspect.
 * @returns True when a hint blocks publishing.
 */
export function hasBlockingHint(hints: OptimizationHint[]): boolean {
    return hints.some((hint) => hint.severity === "error");
}
