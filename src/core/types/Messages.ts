import type { SocialPlatformId, SocialPostSnapshot } from "../../platforms/types";
import type { DestinationRef } from "./DestinationRef";

/**
 * Message types between content script and service worker.
 */
export enum RuntimeMessageType {
    SEND_POST = "SEND_POST",
    TEST_CHANNEL = "TEST_CHANNEL",
    GET_BOT_INFO = "GET_BOT_INFO",
    DISCOVER_CHANNELS = "DISCOVER_CHANNELS",
    GET_CHANNEL_PHOTO = "GET_CHANNEL_PHOTO",
    INJECT_INSTAGRAM_VIDEO_MAP = "INJECT_INSTAGRAM_VIDEO_MAP",
    DEV_RELOAD = "DEV_RELOAD"
}

/**
 * Request from the development reload page to reload the extension and close its tab.
 */
export interface DevReloadMessage {
    type: RuntimeMessageType.DEV_RELOAD;
}

/**
 * Request from a content script to inject the MAIN-world Instagram video map bridge.
 */
export interface InjectInstagramVideoMapMessage {
    type: RuntimeMessageType.INJECT_INSTAGRAM_VIDEO_MAP;
}

/**
 * Payload to send a social post URL to one or more destinations.
 */
export interface SendPostMessage {
    type: RuntimeMessageType.SEND_POST;
    platformId: SocialPlatformId;
    requestId: string;
    /**
     * One or more destinations (capped at MaxDestinationsPerSend), sent in order.
     */
    destinations: DestinationRef[];
    postUrl: string;
    /**
     * Optional DOM snapshot from the content script (photo viewer, Facebook, etc.).
     */
    postSnapshot?: SocialPostSnapshot;
    /**
     * Optional caption edited in the picker (Telegram HTML: escaped text plus `<b>`); replaces the generated one.
     */
    captionHtml?: string;
    /**
     * When true, sent media is hidden behind a Telegram spoiler. Text-only sends are unaffected.
     */
    hasSpoiler?: boolean;
    /**
     * Whether Telegram should show the caption above the media. Per send, off when absent.
     */
    captionAbove?: boolean;
    /**
     * Logged-in X session context captured in the x.com content script.
     */
    xWebSession?: {
        csrfToken?: string;
        protectedHint?: boolean;
    };
}

/**
 * Payload to test a single channel.
 */
export interface TestChannelMessage {    type: RuntimeMessageType.TEST_CHANNEL;
    channelId: string;
}

/**
 * Payload to validate the token of a bot connection.
 */
export interface GetBotInfoMessage {
    type: RuntimeMessageType.GET_BOT_INFO;
    connectionId: string;
}

/**
 * Payload to discover channels from the updates of a bot connection.
 */
export interface DiscoverChannelsMessage {
    type: RuntimeMessageType.DISCOVER_CHANNELS;
    connectionId: string;
}

/**
 * Payload to load the photo of a configured bot channel.
 */
export interface GetChannelPhotoMessage {
    type: RuntimeMessageType.GET_CHANNEL_PHOTO;
    channelId: string;
}

/**
 * Reply to {@link GetChannelPhotoMessage}.
 */
export interface ChannelPhotoResponse {
    /**
     * Photo as a data URL, or null when the channel has none.
     */
    dataUrl: string | null;
}

/**
 * Every message the service worker can receive from an extension page or content script.
 */
export type RuntimeMessage =
    | SendPostMessage
    | TestChannelMessage
    | GetBotInfoMessage
    | DiscoverChannelsMessage
    | GetChannelPhotoMessage
    | InjectInstagramVideoMapMessage
    | DevReloadMessage;
