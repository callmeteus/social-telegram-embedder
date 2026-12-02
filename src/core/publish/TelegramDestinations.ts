import { DestinationProvider, SendConnectionType, type ExtensionConfig } from "../types/Config";
import { DestinationRefType, TelegramPeerKind, type DestinationRef } from "../types/DestinationRef";
import type { TelegramDialogEntry } from "../telegram-user/Dialogs";

/**
 * How a Telegram destination is reached.
 */
export type TelegramDestinationRoute = "account" | "bot";

/**
 * A Telegram chat or channel the composer can target.
 */
export interface TelegramDestination {
    ref: DestinationRef;
    title: string;
    kind: TelegramPeerKind;
    route: TelegramDestinationRoute;
    supportsStory: boolean;
}

/**
 * Dialogs of one connected account, already filtered to writable chats.
 */
export interface TelegramAccountDialogs {
    connectionId: string;
    entries: TelegramDialogEntry[];
}

/**
 * Lists every Telegram feed destination: bot channels plus the account chats.
 *
 * @param config - Extension configuration.
 * @param dialogs - Writable account dialogs.
 * @returns Telegram feed destinations.
 */
export function listTelegramDestinations(
    config: ExtensionConfig,
    dialogs: TelegramAccountDialogs[] = []
): TelegramDestination[] {
    const destinations: TelegramDestination[] = [];

    for (const channel of config.channels) {
        if (channel.provider !== DestinationProvider.TELEGRAM) {
            continue;
        }

        destinations.push({
            ref: {
                type: DestinationRefType.CHANNEL,
                channelId: channel.id
            },
            title: channel.label || channel.chatId,
            kind: TelegramPeerKind.CHANNEL,
            route: "bot",
            supportsStory: false
        });
    }

    for (const account of dialogs) {
        for (const entry of account.entries) {
            destinations.push({
                ref: {
                    type: DestinationRefType.TELEGRAM_PEER,
                    connectionId: account.connectionId,
                    peerId: entry.peerId,
                    kind: entry.kind,
                    title: entry.title,
                    ...(entry.topicId === undefined ? {} : { topicId: entry.topicId })
                },
                title: entry.title,
                kind: entry.kind,
                route: "account",
                supportsStory: false
            });
        }
    }

    return destinations;
}

/**
 * Lists the Telegram story destinations: the accounts themselves plus the channels
 * the account manages. Groups and bots cannot post stories.
 *
 * @param config - Extension configuration.
 * @param dialogs - Writable account dialogs.
 * @returns Account and channel story destinations.
 */
export function listTelegramStoryDestinations(
    config: ExtensionConfig,
    dialogs: TelegramAccountDialogs[] = []
): TelegramDestination[] {
    const accounts: TelegramDestination[] = config.connections
        .filter((connection) => connection.type === SendConnectionType.TELEGRAM_ACCOUNT)
        .map((connection) => ({
            ref: {
                type: DestinationRefType.TELEGRAM_PEER,
                connectionId: connection.id,
                peerId: connection.accountId ?? 0,
                kind: TelegramPeerKind.USER,
                title: connection.displayName
            },
            title: connection.displayName,
            kind: TelegramPeerKind.USER,
            route: "account" as const,
            supportsStory: true
        }));

    const channels: TelegramDestination[] = [];

    for (const account of dialogs) {
        for (const entry of account.entries) {
            if (entry.kind !== TelegramPeerKind.CHANNEL) {
                continue;
            }

            channels.push({
                ref: {
                    type: DestinationRefType.TELEGRAM_PEER,
                    connectionId: account.connectionId,
                    peerId: entry.peerId,
                    kind: TelegramPeerKind.CHANNEL,
                    title: entry.title,
                    ...(entry.topicId === undefined ? {} : { topicId: entry.topicId })
                },
                title: entry.title,
                kind: TelegramPeerKind.CHANNEL,
                route: "account",
                supportsStory: true
            });
        }
    }

    return [...accounts, ...channels];
}

/**
 * True when the destination belongs to the Telegram story channel.
 *
 * @param destination - Telegram destination.
 * @returns True for the account story destination.
 */
export function isTelegramStoryDestination(destination: TelegramDestination): boolean {
    return destination.supportsStory;
}
