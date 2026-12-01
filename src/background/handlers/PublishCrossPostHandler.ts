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
    PublishOutcomeState,
    type OutboundPost,
    type PublishPrivacy,
    type PublishTarget,
    type StorySticker
} from "../../core/types/Publish";
import type { DestinationSendOutcome } from "../../core/types/Results";
import { SocialNetworkId } from "../../core/types/SocialNetwork";
import { SocialSiteDestinationSender } from "../publish/SocialSiteDestinationSender";

/** Pause between consecutive sends from the same Telegram account. */
const PublishUserSendDelayMs = 1500;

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
 */
export async function handlePublishCrossPost(message: PublishCrossPostMessage): Promise<SendPostResult> {
    const invalid = validatePublishRequest(message);

    if (invalid) {
        return { ok: false, error: invalid };
    }

    const config = await loadConfig();
    const onProgress = createProgressBroadcaster(message.requestId);
    const outcomes: DestinationSendOutcome[] = [];
    const succeeded: DestinationRef[] = [];
    const floodWaits = new Map<string, number>();
    const prepared = await prepareTargets(config, message, onProgress);
    const accountIds = new Set<string>();

    for (const target of prepared) {
        if (target.ref.type === DestinationRefType.TELEGRAM_PEER) {
            accountIds.add(target.ref.connectionId);
        }
    }

    const releases = Array.from(accountIds, (connectionId) => telegramUserSessions.get(connectionId).acquire());

    try {
        for (let index = 0; index < prepared.length; index++) {
            const target = prepared[index];
            const accountId = target.ref.type === DestinationRefType.TELEGRAM_PEER ? target.ref.connectionId : null;
            const floodWaitSeconds = accountId === null ? undefined : floodWaits.get(accountId);

            if (floodWaitSeconds !== undefined) {
                outcomes.push({
                    label: target.label,
                    ok: false,
                    error: formatTelegramUserError({ code: TelegramUserErrorCode.FLOOD_WAIT, waitSeconds: floodWaitSeconds })
                });
                continue;
            }

            if (!target.sender) {
                outcomes.push({ label: target.label, ok: false, error: target.error ?? t("errorDestinationNotSupported") });
                continue;
            }

            const progress = prepared.length > 1
                ? (update: { message: string; percent?: number }) => onProgress?.({
                    ...update,
                    message: t("progressDestinationPrefix", [String(index + 1), String(prepared.length), target.label, update.message])
                })
                : onProgress;

            const result = await target.sender.sendSocialPost(target.post, {
                onProgress: progress,
                captionHtml: target.captionHtml,
                channelId: target.channelId,
                privacy: target.privacy,
                storyStickers: target.stickers
            });

            outcomes.push({
                label: target.label,
                ok: result.ok,
                error: result.ok ? undefined : result.error,
                state: result.state,
                privacyApplied: result.privacyApplied,
                stickersApplied: result.stickersApplied
            });

            if (result.ok) {
                succeeded.push(target.ref);
            } else if (result.floodWaitSeconds !== undefined && accountId !== null) {
                floodWaits.set(accountId, result.floodWaitSeconds);
            }

            const next = prepared[index + 1];
            const nextSameAccount = accountId !== null
                && next?.ref.type === DestinationRefType.TELEGRAM_PEER
                && next.ref.connectionId === accountId;

            if (nextSameAccount && !floodWaits.has(accountId)) {
                await new Promise((resolve) => setTimeout(resolve, PublishUserSendDelayMs));
            }
        }

        await recordRecentDestinations(succeeded);
        return summarize(outcomes);
    } finally {
        for (const release of releases) {
            release();
        }
    }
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

function summarize(outcomes: DestinationSendOutcome[]): SendPostResult {
    const failures = outcomes.filter((outcome) => !outcome.ok);
    const prefilled = outcomes.filter((outcome) => outcome.ok && outcome.state === PublishOutcomeState.PREFILLED).length;

    if (outcomes.length === 1) {
        return {
            ok: outcomes[0].ok,
            error: outcomes[0].error,
            outcomes,
            state: outcomes[0].state
        };
    }

    if (failures.length === 0) {
        return {
            ok: true,
            outcomes,
            state: prefilled > 0 ? PublishOutcomeState.PREFILLED : PublishOutcomeState.PUBLISHED
        };
    }

    return {
        ok: false,
        error: t("sentPartialSummary", [
            String(outcomes.length - failures.length),
            String(outcomes.length),
            failures.map((failure) => `${failure.label} (${failure.error ?? t("sendFailed")})`).join("; ")
        ]),
        outcomes
    };
}
