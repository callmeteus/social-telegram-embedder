import type { SocialMediaItem } from "../../platforms/types";
import type { DestinationRef } from "./DestinationRef";
import { SocialNetworkId } from "./SocialNetwork";

/**
 * A channel is a network plus the format of the post.
 */
export enum PublishKind {
    FEED = "FEED",
    STORY = "STORY"
}

/**
 * Audience choices a channel can offer.
 */
export enum PublishPrivacy {
    PUBLIC = "public",
    CONTACTS = "contacts",
    CLOSE_FRIENDS = "close-friends",
    FRIENDS = "friends",
    FRIENDS_EXCEPT = "friends-except",
    FRIENDS_SPECIFIC = "friends-specific",
    ONLY_ME = "only-me"
}

/**
 * How a social profile publishes.
 */
export type SocialProfileKind = "profile" | "page";

/**
 * Every channel the composer can target.
 */
export enum PublishChannelId {
    TELEGRAM_FEED = "telegram-feed",
    TELEGRAM_STORY = "telegram-story",
    X_FEED = "x-feed",
    FACEBOOK_FEED = "facebook-feed",
    FACEBOOK_STORY = "facebook-story",
    INSTAGRAM_FEED = "instagram-feed",
    INSTAGRAM_STORY = "instagram-story"
}

/**
 * Sticker types a story can carry.
 */
export enum StoryStickerType {
    LINK = "link",
    MENTION = "mention",
    HASHTAG = "hashtag",
    LOCATION = "location",
    TELEGRAM_POST = "telegram-post"
}

/**
 * Whether a destination finished publishing or is waiting for the user.
 */
export enum PublishOutcomeState {
    PUBLISHED = "PUBLISHED",
    PREFILLED = "PREFILLED"
}

/**
 * Center of a sticker, in fractions of the rendered media.
 */
export interface StoryStickerPlacement {
    x: number;
    y: number;
}

/**
 * A sticker placed on a story.
 */
export interface StorySticker {
    id: string;
    type: StoryStickerType;
    /**
     * Text shown on the sticker: link title or place name.
     */
    title?: string;
    /**
     * Target: URL, @handle, #tag, "lat,lng" or a t.me post link.
     */
    value: string;
    /**
     * Extra line: place address.
     */
    subtitle?: string;
    placement: StoryStickerPlacement;
}

/**
 * Anything an emitter can publish, authored by the composer.
 */
export interface OutboundPost {
    text: string;
    /**
     * Telegram HTML authored in the composer (escaped text with `<b>` and links).
     */
    captionHtml?: string;
    media: SocialMediaItem[];
}

/**
 * One destination of a cross-post, with its own audience and stickers.
 */
export interface PublishTarget {
    channelId: PublishChannelId;
    ref: DestinationRef;
    privacy: PublishPrivacy;
    storyStickers: StorySticker[];
    /**
     * Text and media that replace the shared content for this channel.
     */
    override?: Partial<OutboundPost>;
}

/**
 * Rules and capabilities of one channel.
 */
export interface PublishChannelProfile {
    id: PublishChannelId;
    network: SocialNetworkId;
    kind: PublishKind;
    labelKey: string;
    supportsMarkdown: boolean;
    linkPolicy: "none" | "reach-penalty" | "not-clickable";
    hashtagRange: { min: number; max: number };
    captionLimit: number;
    media: { max: number; exact?: number; requiresMedia: boolean };
    publishing: "api" | "site-prefill";
    storyStickers: { types: StoryStickerType[]; max: number };
}

/**
 * Maximum media items the composer accepts for one post.
 */
export const MaxOutboundMedia = 10;
