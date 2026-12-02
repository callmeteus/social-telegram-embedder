import {
    PublishChannelId,
    PublishKind,
    StoryStickerType,
    type PublishChannelProfile
} from "../types/Publish";
import { SocialNetworkId } from "../types/SocialNetwork";

const allStickerTypes = [
    StoryStickerType.LINK,
    StoryStickerType.MENTION,
    StoryStickerType.HASHTAG,
    StoryStickerType.LOCATION
];
/**
 * Every channel the composer knows, in display order.
 */
export const publishChannels: PublishChannelProfile[] = [
    {
        id: PublishChannelId.TELEGRAM_FEED,
        network: SocialNetworkId.TELEGRAM,
        kind: PublishKind.FEED,
        labelKey: "composerChannelTelegram",
        supportsMarkdown: true,
        linkPolicy: "none",
        hashtagRange: { min: 0, max: 10 },
        captionLimit: 1024,
        media: { max: 10, requiresMedia: false },
        publishing: "api",
        storyStickers: { types: [], max: 0 }
    },
    {
        id: PublishChannelId.TELEGRAM_STORY,
        network: SocialNetworkId.TELEGRAM,
        kind: PublishKind.STORY,
        labelKey: "composerChannelTelegramStory",
        supportsMarkdown: true,
        linkPolicy: "none",
        hashtagRange: { min: 0, max: 10 },
        captionLimit: 1024,
        media: { max: 1, exact: 1, requiresMedia: true },
        publishing: "api",
        storyStickers: {
            types: [StoryStickerType.LINK, StoryStickerType.MENTION, StoryStickerType.HASHTAG],
            max: 5
        }
    },
    {
        id: PublishChannelId.X_FEED,
        network: SocialNetworkId.X,
        kind: PublishKind.FEED,
        labelKey: "composerChannelX",
        supportsMarkdown: false,
        linkPolicy: "none",
        hashtagRange: { min: 0, max: 2 },
        captionLimit: 280,
        media: { max: 4, requiresMedia: false },
        publishing: "site-prefill",
        storyStickers: { types: [], max: 0 }
    },
    {
        id: PublishChannelId.FACEBOOK_FEED,
        network: SocialNetworkId.FACEBOOK,
        kind: PublishKind.FEED,
        labelKey: "composerChannelFacebook",
        supportsMarkdown: false,
        linkPolicy: "reach-penalty",
        hashtagRange: { min: 1, max: 3 },
        captionLimit: 63_206,
        media: { max: 10, requiresMedia: false },
        publishing: "site-prefill",
        storyStickers: { types: [], max: 0 }
    },
    {
        id: PublishChannelId.FACEBOOK_STORY,
        network: SocialNetworkId.FACEBOOK,
        kind: PublishKind.STORY,
        labelKey: "composerChannelFacebookStory",
        supportsMarkdown: false,
        linkPolicy: "not-clickable",
        hashtagRange: { min: 0, max: 3 },
        captionLimit: 100,
        media: { max: 1, exact: 1, requiresMedia: true },
        publishing: "site-prefill",
        storyStickers: { types: allStickerTypes, max: 3 }
    },
    {
        id: PublishChannelId.INSTAGRAM_FEED,
        network: SocialNetworkId.INSTAGRAM,
        kind: PublishKind.FEED,
        labelKey: "composerChannelInstagram",
        supportsMarkdown: false,
        linkPolicy: "not-clickable",
        hashtagRange: { min: 3, max: 8 },
        captionLimit: 2200,
        media: { max: 10, requiresMedia: true },
        publishing: "site-prefill",
        storyStickers: { types: [], max: 0 }
    },
    {
        id: PublishChannelId.INSTAGRAM_STORY,
        network: SocialNetworkId.INSTAGRAM,
        kind: PublishKind.STORY,
        labelKey: "composerChannelInstagramStory",
        supportsMarkdown: false,
        linkPolicy: "not-clickable",
        hashtagRange: { min: 0, max: 3 },
        captionLimit: 100,
        media: { max: 1, exact: 1, requiresMedia: true },
        publishing: "site-prefill",
        storyStickers: { types: allStickerTypes, max: 3 }
    }
];

/**
 * Finds a channel profile by id.
 *
 * @param channelId - Channel identifier.
 * @returns The channel profile.
 */
export function getPublishChannel(channelId: PublishChannelId): PublishChannelProfile {
    const channel = publishChannels.find((entry) => entry.id === channelId);

    if (!channel) {
        throw new Error(`Unknown publish channel: ${channelId}`);
    }

    return channel;
}

/**
 * True for channels that carry a story link and stickers.
 *
 * @param channelId - Channel identifier.
 * @returns True for story channels.
 */
export function isStoryChannel(channelId: PublishChannelId): boolean {
    return getPublishChannel(channelId).kind === PublishKind.STORY;
}
