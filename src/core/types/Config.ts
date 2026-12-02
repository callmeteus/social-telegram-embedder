import type { DestinationRef, RecentDestination } from "./DestinationRef";
import type { SocialNetworkId } from "./SocialNetwork";
import type { SocialProfileKind } from "./Publish";

/**
 * Messaging services that can receive posts.
 */
export enum DestinationProvider {
    TELEGRAM = "TELEGRAM",
    DISCORD = "DISCORD"
}

/**
 * Kinds of send connection the user can add on the options page.
 */
export enum SendConnectionType {
    /**
     * A Telegram bot (token from @BotFather) with its own list of destinations.
     */
    TELEGRAM_BOT = "TELEGRAM_BOT",
    /**
     * A Telegram user account (MTProto) that sends to any chat it can write to.
     */
    TELEGRAM_ACCOUNT = "TELEGRAM_ACCOUNT"
}

/**
 * A Telegram bot the user added.
 */
export interface TelegramBotConnection {
    id: string;
    type: SendConnectionType.TELEGRAM_BOT;
    botToken: string;
    /**
     * Bot username cached after the token is validated (without "@").
     */
    username: string;
}

/**
 * A Telegram account logged in on this device. Only non-secret state lives here; the session
 * and the api credentials stay in chrome.storage.local and IndexedDB on this device only.
 */
export interface TelegramAccountConnection {
    id: string;
    type: SendConnectionType.TELEGRAM_ACCOUNT;
    /**
     * Cached account name shown before the client connects.
     */
    displayName: string;
    /**
     * Telegram user id, used to refuse adding the same account twice.
     */
    accountId?: number;
}

/**
 * Any send connection, discriminated by `type`.
 */
export type SendConnection = TelegramBotConnection | TelegramAccountConnection;

/**
 * Fields shared by every destination channel, regardless of provider.
 */
interface BaseDestinationChannel {
    id: string;
    label: string;
}

/**
 * A Telegram channel or chat a bot posts to.
 */
export interface TelegramDestinationChannel extends BaseDestinationChannel {
    provider: DestinationProvider.TELEGRAM;
    chatId: string;
    /**
     * The bot connection that sends here.
     */
    connectionId: string;
    /**
     * Forum topic thread id. When set, sends include message_thread_id.
     */
    topicId?: number;
}

/**
 * A Discord channel reached through an incoming webhook.
 */
export interface DiscordDestinationChannel extends BaseDestinationChannel {
    provider: DestinationProvider.DISCORD;
    webhookUrl: string;
}

/**
 * Any destination channel, discriminated by `provider`.
 */
export type DestinationChannel = TelegramDestinationChannel | DiscordDestinationChannel;

/**
 * A social profile or page the user connected through the browser session.
 * No credentials are stored: publishing reuses the account already logged in on the site.
 */
export interface SocialProfileConnection {
    id: string;
    network: SocialNetworkId;
    label: string;
    /**
     * Public profile or page URL, used to open the right site.
     */
    profileUrl: string;
    kind: SocialProfileKind;
}

/**
 * Current schema version of the persisted configuration.
 */
export const CurrentConfigVersion = 6;

/**
 * Extension settings persisted in chrome.storage.sync.
 */
export interface ExtensionConfig {
    version: number;
    /**
     * Bots and accounts, in the order shown on the options page.
     */
    connections: SendConnection[];
    channels: DestinationChannel[];
    /**
     * Social profiles and pages used by the composer.
     */
    socialProfiles: SocialProfileConnection[];
    /**
     * Newest first, capped at MaxRecentDestinations.
     */
    recentDestinations: RecentDestination[];
    /**
     * Destinations the user pinned to the top of the picker, in pin order.
     */
    pinnedDestinations: DestinationRef[];
    /**
     * Hides the Recent section in the picker. Recents are still recorded.
     */
    hideRecentChats: boolean;
}

/**
 * Builds a fresh default configuration (new object every call, safe to mutate).
 *
 * @returns The result.
 */
export function createDefaultExtensionConfig(): ExtensionConfig {
    return {
        version: CurrentConfigVersion,
        connections: [],
        channels: [],
        socialProfiles: [],
        recentDestinations: [],
        pinnedDestinations: [],
        hideRecentChats: false
    };
}
