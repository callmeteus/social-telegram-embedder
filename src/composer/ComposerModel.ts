import { adaptContentForChannel } from "../core/publish/ContentAdapter";
import { toPlainText, toTelegramCaptionHtml } from "../core/publish/CaptionFormat";
import { collectOptimizationHints, hasBlockingHint, type OptimizationHint } from "../core/publish/OptimizationHints";
import { defaultPrivacy, getPrivacyOptions, normalizePrivacy } from "../core/publish/PrivacyOptions";
import { getPublishChannel, isStoryChannel, publishChannels } from "../core/publish/PublishChannels";
import {
    createStorySticker,
    maxStoryStickers,
    supportedStoryStickers
} from "../core/publish/StoryStickers";import {
    listTelegramDestinations,
    listTelegramStoryDestinations,
    type TelegramDestination
} from "../core/publish/TelegramDestinations";
import type { ExtensionConfig } from "../core/types/Config";
import { t } from "../core/i18n/I18n";
import { DestinationRefType, TelegramPeerKind, getDestinationRefKey, type DestinationRef, type SocialProfileDestinationRef } from "../core/types/DestinationRef";
import {
    PublishChannelId,
    PublishKind,
    PublishPrivacy,
    StoryStickerType,
    type OutboundPost,
    type PublishTarget,
    type SocialProfileKind,
    type StorySticker
} from "../core/types/Publish";
import type { SocialMediaItem } from "../platforms/types";
import type { TelegramDialogEntry } from "../core/telegram-user/Dialogs";

/**
 * A destination the composer can select, with its display data.
 */
export interface ComposerDestination {
    ref: DestinationRef;
    title: string;
    kind: TelegramPeerKind | "profile";
    route: "account" | "bot" | "site";
    supportsStory: boolean;
    profileKind?: SocialProfileKind;
}

/**
 * Editable state of one channel tab.
 */
export interface ChannelDraft {
    channelId: PublishChannelId;
    /**
     * Telegram HTML of the channel text.
     */
    captionHtml: string;
    /**
     * Plain text derived from the HTML, used by non-Telegram channels.
     */
    text: string;
    edited: boolean;
    /**
     * Null means the shared media is used.
     */
    media: SocialMediaItem[] | null;
    privacy: PublishPrivacy;
    stickers: StorySticker[];
    selected: string[];
    comment?: string;
}

/**
 * Everything the composer page holds.
 */
export interface ComposerModel {
    /**
     * Telegram HTML of the shared text.
     */
    sharedCaptionHtml: string;
    /**
     * Plain text derived from the shared HTML.
     */
    sharedText: string;
    sharedMedia: SocialMediaItem[];
    destinations: Record<PublishChannelId, ComposerDestination[]>;
    drafts: Record<PublishChannelId, ChannelDraft>;
    activeChannels: PublishChannelId[];
    activeTab: PublishChannelId | null;
}

/**
 * Account dialogs keyed by connection id.
 */
export interface DialogsByAccount {
    connectionId: string;
    entries: TelegramDialogEntry[];
}

/**
 * Builds the initial destination map for every channel.
 *
 * @param config - Extension configuration.
 * @param dialogs - Writable account dialogs.
 * @returns Destinations per channel.
 */
export function buildDestinations(
    config: ExtensionConfig,
    dialogs: DialogsByAccount[]
): Record<PublishChannelId, ComposerDestination[]> {
    const telegramFeed = listTelegramDestinations(config, dialogs).map(toComposerDestination);
    const telegramStory = listTelegramStoryDestinations(config, dialogs).map(toComposerDestination);
    const sites = config.socialProfiles.map((profile) => {
        const ref: SocialProfileDestinationRef = {
            type: DestinationRefType.SOCIAL_PROFILE,
            network: profile.network,
            profileId: profile.id,
            title: profile.label
        };

        return {
            ref,
            title: profile.label,
            kind: "profile" as const,
            route: "site" as const,
            supportsStory: true,
            profileKind: profile.kind
        };
    });

    const byNetwork = (network: string) => sites.filter((destination) => destination.ref.type === DestinationRefType.SOCIAL_PROFILE && destination.ref.network === network);

    return {
        [PublishChannelId.TELEGRAM_FEED]: telegramFeed,
        [PublishChannelId.TELEGRAM_STORY]: telegramStory,
        [PublishChannelId.X_FEED]: byNetwork("x"),
        [PublishChannelId.FACEBOOK_FEED]: byNetwork("facebook"),
        [PublishChannelId.FACEBOOK_STORY]: byNetwork("facebook"),
        [PublishChannelId.INSTAGRAM_FEED]: byNetwork("instagram"),
        [PublishChannelId.INSTAGRAM_STORY]: byNetwork("instagram")
    };
}

function toComposerDestination(destination: TelegramDestination): ComposerDestination {
    return {
        ref: destination.ref,
        title: destination.title,
        kind: destination.kind,
        route: destination.route,
        supportsStory: destination.supportsStory
    };
}

/**
 * Picks a safe default destination: a bot channel for Telegram feed, the account for stories.
 * Account chats are never selected by default, so a private chat cannot be published by accident.
 */
function defaultSelectedDestinations(
    channelId: PublishChannelId,
    destinations: ComposerDestination[]
): string[] {
    if (destinations.length === 0) {
        return [];
    }

    if (channelId === PublishChannelId.TELEGRAM_STORY) {
        return destinations
            .filter((destination) => destination.kind === TelegramPeerKind.USER)
            .map((destination) => getDestinationRefKey(destination.ref));
    }

    if (channelId === PublishChannelId.TELEGRAM_FEED) {
        const bot = destinations.find((destination) => destination.route === "bot");

        if (bot) {
            return [getDestinationRefKey(bot.ref)];
        }

        const channel = destinations.find((destination) => destination.kind === TelegramPeerKind.CHANNEL);

        return channel ? [getDestinationRefKey(channel.ref)] : [];
    }

    return [getDestinationRefKey(destinations[0].ref)];
}

/**
 * Profile kind used to resolve privacy options for a channel.
 *
 * @param model - Composer model.
 * @param channelId - Channel identifier.
 * @returns The result.
 */
export function destinationKindOf(model: ComposerModel, channelId: PublishChannelId): SocialProfileKind {
    return model.destinations[channelId][0]?.profileKind ?? "profile";
}

/**
 * Creates the model with the channels that have at least one destination.
 *
 * @param config - Extension configuration.
 * @param dialogs - Dialogs.
 * @param sharedCaptionHtml - Shared Caption Html.
 * @returns The result.
 */
export function createModel(
    config: ExtensionConfig,
    dialogs: DialogsByAccount[],
    sharedCaptionHtml = ""
): ComposerModel {
    const destinations = buildDestinations(config, dialogs);
    const activeChannels = publishChannels
        .map((channel) => channel.id)
        .filter((channelId) => destinations[channelId].length > 0);
    const drafts = {} as Record<PublishChannelId, ChannelDraft>;
    const sharedText = toPlainText(sharedCaptionHtml);

    for (const channelId of activeChannels) {
        const channel = getPublishChannel(channelId);
        const destinationKind = destinations[channelId][0]?.profileKind ?? "profile";
        const adapted = adaptContentForChannel(channel, {
            text: sharedText,
            captionHtml: sharedCaptionHtml,
            media: []
        });

        drafts[channelId] = {
            channelId,
            captionHtml: adapted.captionHtml ?? toTelegramCaptionHtml(adapted.text),
            text: adapted.text,
            edited: false,
            media: null,
            privacy: defaultPrivacy(channelId, destinationKind),
            stickers: [],
            selected: defaultSelectedDestinations(channelId, destinations[channelId])
        };
    }

    return {
        sharedCaptionHtml,
        sharedText,
        sharedMedia: [],
        destinations,
        drafts,
        activeChannels,
        activeTab: activeChannels[0] ?? null
    };
}

/**
 * Re-adapts every channel that the user did not edit.
 *
 * @param model - Composer model.
 * @param captionHtml - Caption Html.
 */
export function applySharedCaption(model: ComposerModel, captionHtml: string): void {
    model.sharedCaptionHtml = captionHtml;
    model.sharedText = toPlainText(captionHtml);

    for (const channelId of model.activeChannels) {
        const draft = model.drafts[channelId];
        const channel = getPublishChannel(channelId);

        if (!draft.edited) {
            const adapted = adaptContentForChannel(channel, {
                text: model.sharedText,
                captionHtml,
                media: []
            });

            draft.text = adapted.text;
            draft.captionHtml = adapted.captionHtml ?? toTelegramCaptionHtml(adapted.text);
            draft.comment = adapted.comment;
        }
    }
}

/**
 * Adds a sticker to the channel, respecting the channel limit.
 *
 * @param draft - Channel draft.
 * @param type - Sticker type.
 */
export function addSticker(draft: ChannelDraft, type: StoryStickerType): void {
    const channel = getPublishChannel(draft.channelId);

    if (draft.stickers.length >= channel.storyStickers.max) {
        return;
    }

    if (draft.stickers.some((sticker) => sticker.type === type && sticker.type !== StoryStickerType.LINK)) {
        return;
    }

    draft.stickers.push(createStorySticker(type));
}

/**
 * Returns the effective media of a channel.
 *
 * @param model - Composer model.
 * @param channelId - Channel identifier.
 * @returns Matching items.
 */
export function channelMedia(model: ComposerModel, channelId: PublishChannelId): SocialMediaItem[] {
    return model.drafts[channelId]?.media ?? model.sharedMedia;
}

/**
 * Collects hints for one channel.
 *
 * @param model - Composer model.
 * @param channelId - Channel identifier.
 * @returns Hints for the channel.
 */
export function channelHints(model: ComposerModel, channelId: PublishChannelId): OptimizationHint[] {
    const draft = model.drafts[channelId];
    const channel = getPublishChannel(channelId);
    const media = channelMedia(model, channelId);

    return collectOptimizationHints({
        channel,
        content: { text: draft.text, captionHtml: draft.captionHtml, media },
        privacy: draft.privacy,
        stickers: draft.stickers
    });
}

/**
 * True when any selected destination blocks publishing.
 *
 * @param model - Composer model.
 * @param channelId - Channel identifier.
 * @returns True when the condition holds.
 */
export function channelBlocked(model: ComposerModel, channelId: PublishChannelId): boolean {
    return model.drafts[channelId].selected.length > 0 && hasBlockingHint(channelHints(model, channelId));
}

/**
 * Builds the publish targets from the current model.
 *
 * @param model - Composer model.
 * @param channelIds - Channels to include.
 * @returns Targets for the selected channels.
 */
export function buildTargets(model: ComposerModel, channelIds: PublishChannelId[] = model.activeChannels): PublishTarget[] {
    const targets: PublishTarget[] = [];

    for (const channelId of channelIds) {
        const draft = model.drafts[channelId];
        const destinations = model.destinations[channelId];

        for (const key of draft.selected) {
            const destination = destinations.find((entry) => getDestinationRefKey(entry.ref) === key);

            if (!destination) {
                continue;
            }

            targets.push({
                channelId,
                ref: destination.ref,
                privacy: draft.privacy,
                storyStickers: draft.stickers.map((sticker) => ({ ...sticker })),
                ...(draft.edited
                    ? {
                        override: {
                            text: draft.text,
                            captionHtml: draft.captionHtml,
                            media: draft.media ?? model.sharedMedia
                        }
                    }
                    : draft.media
                        ? { override: { media: draft.media } }
                        : {})
            });
        }
    }

    return targets;
}

/**
 * Shared content sent with the job.
 *
 * @param model - Composer model.
 * @returns Shared content sent with the job.
 */
export function sharedContent(model: ComposerModel): OutboundPost {
    return {
        text: model.sharedText,
        captionHtml: model.sharedCaptionHtml,
        media: model.sharedMedia
    };
}

/**
 * Sticker types the channel accepts.
 *
 * @param channelId - Channel identifier.
 * @returns Matching items.
 */
export function channelStickerTypes(channelId: PublishChannelId): StoryStickerType[] {
    return supportedStoryStickers(channelId);
}

/**
 * Sticker limit of the channel.
 *
 * @param channelId - Channel identifier.
 * @returns Numeric value.
 */
export function channelStickerLimit(channelId: PublishChannelId): number {
    return maxStoryStickers(channelId);
}

/**
 * Privacy options of the channel.
 *
 * @param channelId - Channel identifier.
 * @param destinationKind - Profile or page kind.
 * @returns Matching items.
 */
export function channelPrivacyOptions(channelId: PublishChannelId, destinationKind: SocialProfileKind = "profile"): PublishPrivacy[] {
    return getPrivacyOptions(channelId, destinationKind);
}

/**
 * Normalizes the privacy of a draft.
 *
 * @param draft - Channel draft.
 * @param destinationKind - Profile or page kind.
 * @param privacy - Audience chosen for the channel.
 */
export function setDraftPrivacy(draft: ChannelDraft, destinationKind: SocialProfileKind, privacy: PublishPrivacy): void {
    draft.privacy = normalizePrivacy(draft.channelId, destinationKind, privacy);
}

/**
 * Human label of the channel kind.
 *
 * @param channelId - Channel identifier.
 * @returns Text value.
 */
export function channelKindLabel(channelId: PublishChannelId): string {
    return getPublishChannel(channelId).kind === PublishKind.STORY ? "story" : "feed";
}

/**
 * Label used in counters and the review, telling feed and story apart.
 *
 * @param channelId - Channel identifier.
 * @returns Label used in counters and the review.
 */
export function channelDisplayName(channelId: PublishChannelId): string {
    const channel = getPublishChannel(channelId);

    return channel.kind === PublishKind.STORY
        ? `${t(channel.labelKey)} · Story`
        : t(channel.labelKey);
}
