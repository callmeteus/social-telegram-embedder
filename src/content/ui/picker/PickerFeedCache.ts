import { loadCachedDialogs, loadCachedFolders } from "../../../core/telegram-user/DialogsCache";
import type { TelegramDialogEntry, TelegramFolder } from "../../../core/telegram-user/Dialogs";
import { loadConfig } from "../../../core/storage/Storage";
import { SendConnectionType } from "../../../core/types/Config";
import { loadCachedPickerAvatars } from "./PickerAvatarCache";

/** Last known chat list and folders of one Telegram account, kept in page memory. */
export interface PickerFeedSnapshot {
    dialogs: TelegramDialogEntry[];
    folders: TelegramFolder[];
}

const feeds = new Map<string, PickerFeedSnapshot>();

/**
 * Returns the in-memory picker feed for an account, so the picker can render synchronously.
 */
export function getMemoryPickerFeed(connectionId: string): PickerFeedSnapshot | undefined {
    return feeds.get(connectionId);
}

/**
 * Stores the latest chat list and folders of an account in page memory.
 */
export function setMemoryPickerFeed(
    connectionId: string,
    dialogs: TelegramDialogEntry[],
    folders: TelegramFolder[]
): void {
    if (dialogs.length === 0 && folders.length === 0) {
        return;
    }

    feeds.set(connectionId, { dialogs, folders });
}

/**
 * Clears the in-memory picker feed cache (tests).
 */
export function resetMemoryPickerFeeds(): void {
    feeds.clear();
}

/**
 * Warms the in-memory feed and avatar caches from local storage. Called when the content script
 * starts, so opening the picker later paints the previous state on the very first frame.
 */
export async function prefetchPickerCache(): Promise<void> {
    void loadCachedPickerAvatars();

    let config: Awaited<ReturnType<typeof loadConfig>>;

    try {
        config = await loadConfig();
    } catch (err) {
        console.debug("[picker] cache prefetch config read failed: %O", err);
        return;
    }

    const accountIds = config.connections
        .filter((connection) => connection.type === SendConnectionType.TELEGRAM_ACCOUNT)
        .map((connection) => connection.id);

    await Promise.all(accountIds.map(async (connectionId) => {
        if (feeds.has(connectionId)) {
            return;
        }

        try {
            const [dialogs, folders] = await Promise.all([
                loadCachedDialogs(connectionId),
                loadCachedFolders(connectionId)
            ]);

            if ((dialogs.length > 0 || folders.length > 0) && !feeds.has(connectionId)) {
                feeds.set(connectionId, { dialogs, folders });
            }
        } catch (err) {
            console.debug("[picker] cache prefetch failed for %s: %O", connectionId, err);
        }
    }));
}
