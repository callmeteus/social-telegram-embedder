import type { SocialNetworkId } from "./SocialNetwork";

/**
 * Kinds of Telegram chats reachable from the user account.
 */
export enum TelegramPeerKind {
    USER = "USER",
    BOT = "BOT",
    GROUP = "GROUP",
    CHANNEL = "CHANNEL"
}

/**
 * How a destination is addressed in a send request.
 */
export enum DestinationRefType {
    /**
     * A channel configured on the options page (bot or webhook based).
     */
    CHANNEL = "CHANNEL",
    /**
     * A live chat of a connected Telegram user account.
     */
    TELEGRAM_PEER = "TELEGRAM_PEER",
    /**
     * A social profile or page published through the browser session.
     */
    SOCIAL_PROFILE = "SOCIAL_PROFILE"
}

/**
 * Points to a channel configured on the options page.
 */
export interface ChannelDestinationRef {
    type: DestinationRefType.CHANNEL;
    channelId: string;
}

/**
 * Points to a chat or forum topic of one of the connected Telegram user accounts.
 */
export interface TelegramPeerDestinationRef {
    type: DestinationRefType.TELEGRAM_PEER;
    /**
     * The account connection that sends here.
     */
    connectionId: string;
    /**
     * Marked peer id of the group; for topics, the parent group.
     */
    peerId: number;
    kind: TelegramPeerKind;
    /**
     * Title snapshot so recents render before the live list loads.
     */
    title: string;
    /**
     * Forum topic thread id. When set, the message is sent into that topic.
     */
    topicId?: number;
}

/**
 * Points to a social profile or page configured on the options page.
 */
export interface SocialProfileDestinationRef {
    type: DestinationRefType.SOCIAL_PROFILE;
    network: SocialNetworkId;
    profileId: string;
    /**
     * Title snapshot so recents render before the config loads.
     */
    title: string;
}

/**
 * Any destination a post can be sent to.
 */
export type DestinationRef = ChannelDestinationRef | TelegramPeerDestinationRef | SocialProfileDestinationRef;

/**
 * A destination used recently, newest first in the config.
 */
export interface RecentDestination {
    ref: DestinationRef;
    usedAt: number;
}

/**
 * Maximum number of recent destinations kept in synced storage.
 */
export const MaxRecentDestinations = 8;

/**
 * Maximum number of destinations pinned to the top of the picker (synced storage is small).
 *
 * @returns Text value.
 */
export const MaxPinnedDestinations = 10;

/**
 * Maximum number of destinations a single send can target.
 *
 * @returns Text value.
 */
export const MaxDestinationsPerSend = 10;

/**
 * Returns a stable key identifying a destination, used for dedupe and selection.
 *
 * @param ref - Destination reference.
 * @returns Text value.
 */
export function getDestinationRefKey(ref: DestinationRef): string {
    if (ref.type === DestinationRefType.CHANNEL) {
        return `channel:${ref.channelId}`;
    }

    if (ref.type === DestinationRefType.SOCIAL_PROFILE) {
        return `social:${ref.network}:${ref.profileId}`;
    }

    const base = `peer:${ref.connectionId}:${ref.peerId}`;

    return ref.topicId === undefined ? base : `${base}:topic:${ref.topicId}`;
}
