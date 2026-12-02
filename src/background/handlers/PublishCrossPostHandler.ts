import { createDestinationSender } from "../../core/destinations";
import type { DestinationSender } from "../../core/destinations";
import { t } from "../../core/i18n/I18n";
import { createProgressBroadcaster } from "../ProgressReporter";
import { telegramUserSessions, TelegramUserSessionError } from "../telegram-user";
import { getPublishChannel } from "../../core/publish/PublishChannels";
import { adaptContentForChannel } from "../../core/publish/ContentAdapter";
import { defaultPrivacy, normalizePrivacy } from "../../core/publish/PrivacyOptions";
import { normalizePlacement, clampToCanvas } from "../../core/publish/StoryStickerPlacement";
import { maxStoryStickers, validateStorySticker } from "../../core/publish/StoryStickers";
import { findAccountConnection, findSocialProfile } from "../../core/storage/Connections";
import { findChannelById, loadConfig, recordRecentDestinations } from "../../core/storage/Storage";
import { formatTelegramUserError } from "../../core/telegram-user/Errors";
import { TelegramUserErrorCode } from "../../core/telegram-user/SessionTypes";
import type { ExtensionConfig } from "../../core/types/Config";
import {
    DestinationRefType,
    MaxDestinationsPerSend,
    type DestinationRef
} from "../../core/types/DestinationRef";
import type { PublishCrossPostMessage, SendPostResult } from "../../core/types";
import {
    MaxOutboundMedia,
    type OutboundPost,
    type PublishPrivacy,
    type PublishTarget,
    type StorySticker
} from "../../core/types/Publish";
import { SocialSiteDestinationSender } from "../publish/SocialSiteDestinationSender";
import { runPublishTargets, type PublishRunnerTarget } from "./MultiDestinationSend";

interface PreparedPublishTarget {
    ref: DestinationRef;
    label: string;
    channelId: PublishTarget["channelId"];
    privacy: PublishPrivacy;
    stickers: StorySticker[];
    sender: DestinationSender | null;
    error?: string;
    captionHtml?: string;
    post: OutboundPost;
}

/**
 * Validates the payload before the job is queued.
 *
 * @param message - Message to validate.
 * @returns An error message, or null when valid.
 */
export function validatePublishRequest(message: PublishCrossPostMessage): string | null {
    if (!Array.isArray(message.targets) || message.targets.length === 0) {
        return t("errorChannelNotFound");
    }

    if (message.targets.length > MaxDestinationsPerSend) {
        return t("errorTooManyDestinations", String(MaxDestinationsPerSend));
    }

    if (!message.content || typeof message.content.text !== "string") {
        return t("composerErrorEmptyContent");
    }

    if (message.content.text.length > 10_000) {
        return t("composerErrorTooLong");
    }

    if (!Array.isArray(message.content.media) || message.content.media.length > MaxOutboundMedia) {
        return t("composerErrorTooManyMedia", String(MaxOutboundMedia));
    }

    return null;
}

/**
 * Publishes authored content to every target, adapting the text per channel.
 *
 * @param message - Cross-post message.
 * @returns The summarized result.
 */
export async function handlePublishCrossPost(message: PublishCrossPostMessage): Promise<SendPostResult> {
    const invalid = validatePublishRequest(message);

    if (invalid) {
        return { ok: false, error: invalid };
    }

    const config = await loadConfig();
    const onProgress = createProgressBroadcaster(message.requestId);
    const prepared = await prepareTargets(config, message, onProgress);
    const accountIds = new Set<string>();

    for (const target of prepared) {
        if (target.ref.type === DestinationRefType.TELEGRAM_PEER) {
            accountIds.add(target.ref.connectionId);
        }
    }

    const releases = Array.from(accountIds, (connectionId) => telegramUserSessions.get(connectionId).acquire());

    try {
        const { result, succeeded } = await runPublishTargets({
            targets: prepared.map(toRunnerTarget),
            onProgress,
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
        });

        await recordRecentDestinations(succeeded);
        return result;
    } finally {
        for (const release of releases) {
            release();
        }
    }
}

/**
 * Turns a prepared target into one entry of the shared send loop.
 */
function toRunnerTarget(target: PreparedPublishTarget): PublishRunnerTarget {
    return {
        ref: target.ref,
        resolve: async () => ({
            label: target.label,
            sender: target.sender,
            error: target.error
        }),
        send: (sender, onProgress) => sender.sendSocialPost(target.post, {
            onProgress,
            captionHtml: target.captionHtml,
            channelId: target.channelId,
            privacy: target.privacy,
            storyStickers: target.stickers
        })
    };
}

async function prepareTargets(
    config: ExtensionConfig,
    message: PublishCrossPostMessage,
    onProgress: ReturnType<typeof createProgressBroadcaster>
): Promise<PreparedPublishTarget[]> {
    const prepared: PreparedPublishTarget[] = [];

    for (const target of message.targets) {
        const channel = getPublishChannel(target.channelId);
        const profile = target.ref.type === DestinationRefType.SOCIAL_PROFILE
            ? findSocialProfile(config, target.ref.profileId)
            : undefined;
        const destinationKind = profile?.kind ?? "profile";
        const privacy = normalizePrivacy(target.channelId, destinationKind, target.privacy ?? defaultPrivacy(target.channelId, destinationKind));
        const stickers = sanitizeStickers(target.storyStickers, target.channelId);
        const content: OutboundPost = {
            text: target.override?.text ?? message.content.text,
            captionHtml: target.override?.captionHtml ?? message.content.captionHtml,
            media: target.override?.media ?? message.content.media
        };
        const adapted = adaptContentForChannel(channel, content);
        const label = target.ref.type === DestinationRefType.SOCIAL_PROFILE
            ? `${t(channel.labelKey)} · ${profile?.label ?? target.ref.title}`
            : `${t(channel.labelKey)} · ${describeRef(config, target.ref)}`;
        let sender: DestinationSender | null = null;
        let error: string | undefined;

        if (target.ref.type === DestinationRefType.SOCIAL_PROFILE) {
            if (!profile) {
                error = t("errorDestinationNotSupported");
            } else {
                sender = new SocialSiteDestinationSender(profile);
            }
        } else {
            const resolved = await resolveTelegramSender(config, target.ref);

            sender = resolved.sender;
            error = resolved.error;
        }

        prepared.push({
            ref: target.ref,
            label,
            channelId: target.channelId,
            privacy,
            stickers,
            sender,
            error,
            captionHtml: adapted.captionHtml,
            post: {
                text: adapted.text,
                media: content.media
            }
        });

        onProgress?.({ message: t("composerProgressPrepared", label) });
    }

    return prepared;
}

function sanitizeStickers(stickers: unknown, channelId: PublishTarget["channelId"]): StorySticker[] {
    if (!Array.isArray(stickers)) {
        return [];
    }

    const max = maxStoryStickers(channelId);
    const result: StorySticker[] = [];
    const seen = new Set<string>();

    for (const entry of stickers) {
        if (result.length >= max) {
            break;
        }

        if (!entry || typeof entry !== "object") {
            continue;
        }

        const sticker = entry as StorySticker;

        if (!sticker.type || !sticker.id || seen.has(sticker.id)) {
            continue;
        }

        if (!validateStorySticker(channelId, sticker).ok) {
            continue;
        }

        seen.add(sticker.id);
        result.push({
            ...sticker,
            placement: clampToCanvas(normalizePlacement(sticker.placement))
        });
    }

    return result;
}

async function resolveTelegramSender(
    config: ExtensionConfig,
    ref: DestinationRef
): Promise<{ sender: DestinationSender | null; error?: string }> {
    if (ref.type === DestinationRefType.CHANNEL) {
        if (!findChannelById(config, ref.channelId)) {
            return { sender: null, error: t("errorChannelNotFound") };
        }

        return { sender: createDestinationSender(config, ref) };
    }

    if (ref.type !== DestinationRefType.TELEGRAM_PEER || !findAccountConnection(config, ref.connectionId)) {
        return { sender: null, error: t("errorDestinationNotSupported") };
    }

    try {
        const client = await telegramUserSessions.get(ref.connectionId).getClient();

        return { sender: createDestinationSender(config, ref, client) };
    } catch (err) {
        if (err instanceof TelegramUserSessionError) {
            return { sender: null, error: formatTelegramUserError(err.error) };
        }

        throw err;
    }
}

function describeRef(config: ExtensionConfig, ref: DestinationRef): string {
    if (ref.type === DestinationRefType.CHANNEL) {
        return findChannelById(config, ref.channelId)?.label ?? ref.channelId;
    }

    if (ref.type === DestinationRefType.TELEGRAM_PEER) {
        return ref.title;
    }

    return ref.title;
}
