import { storage } from "../../../core/extension/BrowserApi";

const AVATAR_CACHE_STORAGE_KEY = "pickerAvatarCache:v1";
const MAX_CACHED_AVATARS = 150;
const SAVE_DEBOUNCE_MS = 400;

const avatars = new Map<string, string>();
let loaded = false;
let loading: Promise<boolean> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Returns the cached avatar data URL for a row key, or undefined when nothing is cached.
 */
export function getCachedPickerAvatar(avatarKey: string): string | undefined {
    return avatars.get(avatarKey);
}

/**
 * True when the avatar is already cached locally, so it does not need to be fetched again.
 */
export function hasCachedPickerAvatar(avatarKey: string): boolean {
    return avatars.has(avatarKey);
}

/**
 * Stores an avatar data URL in memory and schedules the local persistence write.
 */
export function setCachedPickerAvatar(avatarKey: string, dataUrl: string | null): void {
    if (!dataUrl) {
        return;
    }

    avatars.delete(avatarKey);
    avatars.set(avatarKey, dataUrl);

    while (avatars.size > MAX_CACHED_AVATARS) {
        const oldest = avatars.keys().next().value;

        if (oldest === undefined) {
            break;
        }

        avatars.delete(oldest);
    }

    scheduleSave();
}

/**
 * Loads persisted avatars once and reports whether any new entry was added.
 */
export function loadCachedPickerAvatars(): Promise<boolean> {
    if (loaded) {
        return Promise.resolve(false);
    }

    if (loading) {
        return loading;
    }

    loading = readStoredAvatars()
        .then((stored) => {
            let added = false;

            for (const [key, dataUrl] of stored) {
                if (!avatars.has(key)) {
                    avatars.set(key, dataUrl);
                    added = true;
                }
            }

            while (avatars.size > MAX_CACHED_AVATARS) {
                const oldest = avatars.keys().next().value;

                if (oldest === undefined) {
                    break;
                }

                avatars.delete(oldest);
            }

            loaded = true;
            return added;
        })
        .finally(() => {
            loading = null;
        });

    return loading;
}

/**
 * Clears the cached avatars from memory and storage.
 */
export function clearCachedPickerAvatars(): void {
    avatars.clear();
    loaded = false;

    if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }

    try {
        if (hasStorage()) {
            void storage.local.remove(AVATAR_CACHE_STORAGE_KEY);
        }
    } catch (err) {
        console.debug("[picker] avatar cache clear failed: %O", err);
    }
}

function hasStorage(): boolean {
    try {
        return typeof storage.local?.get === "function" && typeof storage.local?.set === "function";
    } catch {
        return false;
    }
}

async function readStoredAvatars(): Promise<Map<string, string>> {
    const result = new Map<string, string>();

    if (!hasStorage()) {
        return result;
    }

    try {
        const stored = await storage.local.get(AVATAR_CACHE_STORAGE_KEY);
        const value: unknown = stored[AVATAR_CACHE_STORAGE_KEY];

        if (!value || typeof value !== "object" || Array.isArray(value)) {
            return result;
        }

        for (const [key, dataUrl] of Object.entries(value)) {
            if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
                result.set(key, dataUrl);
            }
        }
    } catch (err) {
        console.debug("[picker] avatar cache read failed: %O", err);
    }

    return result;
}

function scheduleSave(): void {
    if (!hasStorage() || saveTimer !== null) {
        return;
    }

    saveTimer = setTimeout(() => {
        saveTimer = null;
        void persist();
    }, SAVE_DEBOUNCE_MS);
}

async function persist(): Promise<void> {
    if (!hasStorage()) {
        return;
    }

    try {
        await storage.local.set({ [AVATAR_CACHE_STORAGE_KEY]: Object.fromEntries(avatars) });
    } catch (err) {
        console.debug("[picker] avatar cache write failed: %O", err);
    }
}
