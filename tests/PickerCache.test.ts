import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDestinationPicker, showDestinationPicker } from "../src/content/ui/picker";
import { clearCachedPickerAvatars, getCachedPickerAvatar, loadCachedPickerAvatars, setCachedPickerAvatar } from "../src/content/ui/picker/PickerAvatarCache";
import { prefetchPickerCache, resetMemoryPickerFeeds } from "../src/content/ui/picker/PickerFeedCache";
import { TelegramPeerKind } from "../src/core/types/DestinationRef";
import { createDefaultExtensionConfig, SendConnectionType } from "../src/core/types/Config";
import { TelegramUserSessionState } from "../src/core/telegram-user/SessionTypes";
import { DialogsPortMessageType } from "../src/core/telegram-user/PortProtocol";
import { createFakePort } from "./helpers/FakePort";

function createFakeStorage(
    initial: Record<string, unknown> = {},
    syncInitial: Record<string, unknown> = {}
): {
    data: Record<string, unknown>;
    syncData: Record<string, unknown>;
    local: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };
    sync: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> };
} {
    const data: Record<string, unknown> = { ...initial };
    const syncData: Record<string, unknown> = { ...syncInitial };
    const local = {
        get: vi.fn(async (key: string) => ({ [key]: data[key] })),
        set: vi.fn(async (values: Record<string, unknown>) => {
            Object.assign(data, values);
        }),
        remove: vi.fn(async (keys: string | string[]) => {
            for (const key of Array.isArray(keys) ? keys : [keys]) {
                delete data[key];
            }
        })
    };
    const sync = {
        get: vi.fn(async (key: string) => ({ [key]: syncData[key] })),
        set: vi.fn(async (values: Record<string, unknown>) => {
            Object.assign(syncData, values);
        })
    };

    return { data, syncData, local, sync };
}

function installStorage(
    local: ReturnType<typeof createFakeStorage>["local"],
    sync?: ReturnType<typeof createFakeStorage>["sync"]
): void {
    Object.assign(globalThis.chrome as unknown as { storage: unknown }, { storage: { local, sync } });
}

function removeStorage(): void {
    delete (globalThis.chrome as unknown as { storage?: unknown }).storage;
}

function configWithAccount(): ReturnType<typeof createDefaultExtensionConfig> {
    const config = createDefaultExtensionConfig();

    config.connections = [{ id: "cache-acc", type: SendConnectionType.TELEGRAM_ACCOUNT, displayName: "Gio" }];
    return config;
}

function dialog(peerId: number, title: string, lastMessageAt: number): {
    peerId: number;
    kind: TelegramPeerKind;
    title: string;
    canPost: boolean;
    isPinned: boolean;
    isArchived: boolean;
    lastMessageAt: number;
    hasAvatar: boolean;
} {
    return {
        peerId,
        kind: TelegramPeerKind.GROUP,
        title,
        canPost: true,
        isPinned: false,
        isArchived: false,
        lastMessageAt,
        hasAvatar: false
    };
}

function labels(): string[] {
    return Array.from(document.querySelectorAll(".x2tg-picker__item .x2tg-picker__label"))
        .map((node) => node.textContent ?? "");
}

afterEach(() => {
    closeDestinationPicker();
    resetMemoryPickerFeeds();
    clearCachedPickerAvatars();
    removeStorage();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

describe("picker avatar cache", () => {
    it("persists avatars to local storage and hydrates them in a fresh session", async () => {
        vi.useFakeTimers();
        const fake = createFakeStorage();
        installStorage(fake.local);

        setCachedPickerAvatar("peer:cache-acc:1", "data:image/jpeg;base64,AAAA");
        expect(getCachedPickerAvatar("peer:cache-acc:1")).toBe("data:image/jpeg;base64,AAAA");

        vi.advanceTimersByTime(400);
        await Promise.resolve();
        await Promise.resolve();

        expect(fake.local.set).toHaveBeenCalledWith({
            "pickerAvatarCache:v1": { "peer:cache-acc:1": "data:image/jpeg;base64,AAAA" }
        });

        // Fresh module session, same persisted storage.
        vi.resetModules();
        const fresh = await import("../src/content/ui/picker/PickerAvatarCache");

        expect(await fresh.loadCachedPickerAvatars()).toBe(true);
        expect(fresh.getCachedPickerAvatar("peer:cache-acc:1")).toBe("data:image/jpeg;base64,AAAA");
    });

    it("does not persist empty avatar results", async () => {
        vi.useFakeTimers();
        const fake = createFakeStorage();
        installStorage(fake.local);

        setCachedPickerAvatar("peer:cache-acc:2", null);
        vi.advanceTimersByTime(1000);

        expect(fake.local.set).not.toHaveBeenCalled();
        expect(getCachedPickerAvatar("peer:cache-acc:2")).toBeUndefined();
    });
});

describe("destination picker cached state", () => {
    it("renders the cached chat list first, then replaces it after the fresh load", async () => {
        const fake = createFakeStorage({
            "telegramUserDialogsCache:cache-acc": [
                dialog(-1001, "Cached Group", 100),
                dialog(-1002, "Cached Channel", 90)
            ]
        });
        installStorage(fake.local);

        const port = createFakePort();
        showDestinationPicker({
            config: configWithAccount(),
            onSend: vi.fn(),
            connectDialogs: () => port.port
        });

        await vi.waitFor(() => expect(labels()).toEqual(["Cached Group", "Cached Channel"]));

        port.emit({ type: DialogsPortMessageType.SESSION, snapshot: { state: TelegramUserSessionState.READY, hasCredentials: true } });
        port.emit({
            type: DialogsPortMessageType.PAGE,
            entries: [
                dialog(-1002, "Fresh Channel", 200),
                dialog(-1003, "Fresh Group", 150)
            ],
            done: true
        });

        expect(labels()).toEqual(["Fresh Channel", "Fresh Group"]);
    });

    it("prefetches the last state and paints it on the very first frame", async () => {
        const config = configWithAccount();
        const fake = createFakeStorage(
            {
                "telegramUserDialogsCache:cache-acc": [dialog(-1001, "Prefetched Group", 100)]
            },
            {
                xToTelegramConfig: config
            }
        );
        installStorage(fake.local, fake.sync);

        await prefetchPickerCache();

        const port = createFakePort();
        showDestinationPicker({
            config,
            onSend: vi.fn(),
            connectDialogs: () => port.port
        });

        // Synchronous check: no await before reading the rows.
        expect(labels()).toEqual(["Prefetched Group"]);
        expect(document.querySelector(".x2tg-picker__status")).toBeNull();
    });

    it("shows cached avatars immediately without requesting them again", async () => {
        const fake = createFakeStorage({
            "telegramUserDialogsCache:cache-acc": [
                dialog(-1001, "Cached Group", 100)
            ],
            "pickerAvatarCache:v1": {
                "peer:cache-acc:-1001": "data:image/jpeg;base64,CACHED"
            }
        });
        installStorage(fake.local);

        const port = createFakePort();
        showDestinationPicker({
            config: configWithAccount(),
            onSend: vi.fn(),
            connectDialogs: () => port.port
        });

        await loadCachedPickerAvatars();
        await vi.waitFor(() => expect(labels()).toEqual(["Cached Group"]));

        const image = document.querySelector<HTMLImageElement>(".x2tg-picker__item .x2tg-picker__avatar img");

        expect(image?.getAttribute("src")).toBe("data:image/jpeg;base64,CACHED");
        const avatarRequests = port.posted.filter((message) => (message as { type: string }).type === "GET_AVATAR");
        expect(avatarRequests).toHaveLength(0);
    });
});
