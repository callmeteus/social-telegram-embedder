import { storage } from "../extension/BrowserApi";

/**
 * GitHub repository that publishes the extension releases.
 */
export const UPDATE_REPOSITORY = "callmeteus/social-telegram-embedder";

/**
 * Endpoint with the newest published release, used to detect outdated installs.
 */
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`;

/**
 * How long a cached "latest version" answer stays fresh before re-checking.
 */
export const UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Storage key of the cached update check result.
 */
const UPDATE_CHECK_STORAGE_KEY = "xToTelegramUpdateCheck";

/**
 * Result of comparing the installed version with the newest published release.
 */
export interface UpdateStatus {
    /**
     * Version installed on this device, without the leading "v".
     */
    currentVersion: string;

    /**
     * Newest version published on GitHub, without the leading "v", when known.
     */
    latestVersion: string | null;

    /**
     * URL of the newest release page, when known.
     */
    releaseUrl: string | null;

    /**
     * True when a newer version is published.
     */
    updateAvailable: boolean;
}

/**
 * Cached update check persisted across popup opens.
 */
interface CachedUpdateCheck {
    latestVersion: string;
    releaseUrl: string | null;
    checkedAt: number;
}

/**
 * Compares two dotted numeric versions.
 *
 * @param left - First version, with or without a leading "v".
 * @param right - Second version, with or without a leading "v".
 * @returns Negative when left is older, zero when equal, positive when left is newer.
 */
export function compareVersions(left: string, right: string): number {
    const leftParts = parseVersionParts(left);
    const rightParts = parseVersionParts(right);
    const length = Math.max(leftParts.length, rightParts.length);

    for (let index = 0; index < length; index += 1) {
        const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);

        if (difference !== 0) {
            return difference;
        }
    }

    return 0;
}

/**
 * Parses a dotted version into numeric parts, ignoring any leading "v".
 *
 * @param version - Version text such as "v1.8.0".
 * @returns Numeric parts, empty for unparseable input.
 */
function parseVersionParts(version: string): number[] {
    return version
        .trim()
        .replace(/^v/i, "")
        .split(".")
        .map((part) => Number.parseInt(part, 10))
        .filter((part) => Number.isFinite(part));
}

/**
 * Checks whether a newer version than the installed one is published.
 *
 * @param currentVersion - Installed version from the extension manifest.
 * @param fetchLatest - Source of the newest published version, injectable for tests.
 * @param now - Current time in milliseconds, injectable for tests.
 * @returns The update status, with updateAvailable false when the check fails.
 */
export async function checkForUpdate(
    currentVersion: string,
    fetchLatest: () => Promise<{ latestVersion: string; releaseUrl: string | null } | null> = fetchLatestRelease,
    now: () => number = Date.now
): Promise<UpdateStatus> {
    const cached = await readCachedUpdateCheck(now());

    if (cached) {
        return buildUpdateStatus(currentVersion, cached.latestVersion, cached.releaseUrl);
    }

    const latest = await fetchLatest().catch(() => null);

    if (!latest) {
        return buildUpdateStatus(currentVersion, null, null);
    }

    await storeUpdateCheck({
        latestVersion: latest.latestVersion,
        releaseUrl: latest.releaseUrl,
        checkedAt: now()
    });

    return buildUpdateStatus(currentVersion, latest.latestVersion, latest.releaseUrl);
}

/**
 * Builds the update status for a pair of versions.
 *
 * @param currentVersion - Installed version.
 * @param latestVersion - Newest published version, or null when unknown.
 * @param releaseUrl - Newest release page URL, or null when unknown.
 * @returns The update status.
 */
function buildUpdateStatus(
    currentVersion: string,
    latestVersion: string | null,
    releaseUrl: string | null
): UpdateStatus {
    return {
        currentVersion,
        latestVersion,
        releaseUrl,
        updateAvailable: latestVersion !== null && compareVersions(latestVersion, currentVersion) > 0
    };
}

/**
 * Fetches the newest GitHub release for this extension.
 *
 * @returns The release tag and page URL, or null when unavailable.
 */
async function fetchLatestRelease(): Promise<{ latestVersion: string; releaseUrl: string | null } | null> {
    const response = await fetch(LATEST_RELEASE_URL, {
        headers: { Accept: "application/vnd.github+json" }
    });

    if (!response.ok) {
        return null;
    }

    const body = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
    const latestVersion = typeof body.tag_name === "string" ? body.tag_name.replace(/^v/i, "") : "";

    if (!latestVersion) {
        return null;
    }

    return {
        latestVersion,
        releaseUrl: typeof body.html_url === "string" ? body.html_url : null
    };
}

/**
 * Reads the cached update check while it is still fresh.
 *
 * @param now - Current time in milliseconds.
 * @returns The cached check, or null when missing or stale.
 */
async function readCachedUpdateCheck(now: number): Promise<CachedUpdateCheck | null> {
    let result: Record<string, unknown> = {};

    try {
        result = await storage.local.get(UPDATE_CHECK_STORAGE_KEY);
    } catch {
        return null;
    }

    const cached = result[UPDATE_CHECK_STORAGE_KEY] as CachedUpdateCheck | undefined;

    if (!cached || typeof cached.latestVersion !== "string" || typeof cached.checkedAt !== "number") {
        return null;
    }

    return now - cached.checkedAt < UPDATE_CHECK_TTL_MS ? cached : null;
}

/**
 * Persists an update check result.
 *
 * @param check - Fresh check result to cache.
 */
async function storeUpdateCheck(check: CachedUpdateCheck): Promise<void> {
    try {
        await storage.local.set({
            [UPDATE_CHECK_STORAGE_KEY]: check
        });
    } catch {
        // Cache is best-effort; a failed write only means re-checking sooner.
    }
}
