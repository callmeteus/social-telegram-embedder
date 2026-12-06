import type { DestinationSender } from "../../core/destinations";
import { t } from "../../core/i18n/I18n";
import { fetchBlobWithProgress, formatDownloadProgressMessage } from "../../core/network/FetchProgress";
import type { SendProgressCallback } from "../../core/network/SendProgress";
import { sanitizeDestinationRef } from "../../core/storage/ConfigMigrations";
import { getMediaDownloadUrl, resolveLocalMediaBlob } from "../../core/telegram/TelegramFileUtils";
import { formatTelegramUserError } from "../../core/telegram-user/Errors";
import { TelegramUserErrorCode } from "../../core/telegram-user/SessionTypes";
import { DestinationRefType, getDestinationRefKey, type DestinationRef } from "../../core/types/DestinationRef";
import type { DestinationSendOutcome, SendPostResult, SendResult } from "../../core/types/Results";
import type { FetchedSocialPost, SocialPlatform } from "../../platforms/types";

/**
 * Pause between consecutive sends from the Telegram account, to stay clear of flood limits.
 */
export const TelegramUserSendDelayMs = 1500;

/**
 * A destination ready to send to, or the reason it cannot be used.
 */
export interface ResolvedDestination {
    label: string;
    sender: DestinationSender | null;
    error?: string;
}

/**
 * One destination of a shared send loop.
 */
export interface PublishRunnerTarget {
    ref: DestinationRef;
    /**
     * Resolves the sender and its label right before the send.
     */
    resolve(): Promise<ResolvedDestination>;
    /**
     * Sends with the resolved sender.
     */
    send(sender: DestinationSender, onProgress?: SendProgressCallback): Promise<SendResult>;
}

/**
 * Inputs of the shared loop used by every multi-destination send.
 */
export interface PublishRunnerOptions {
    targets: PublishRunnerTarget[];
    onProgress?: SendProgressCallback;
    sleep(ms: number): Promise<void>;
}

/**
 * Side effects of a multi-destination send; injected for tests.
 */
export interface MultiDestinationSendDeps {
    resolveDestination(ref: DestinationRef): Promise<ResolvedDestination>;
    prefetchMedia(post: FetchedSocialPost, onProgress?: SendProgressCallback): Promise<FetchedSocialPost>;
    sleep(ms: number): Promise<void>;
}

/**
 * What to send and where.
 */
export interface MultiDestinationSendParams {
    platform: Pick<SocialPlatform, "sendPost">;
    /**
     * Post details, or null to send only the link.
     */
    post: FetchedSocialPost | null;
    normalizedUrl: string;
    destinations: DestinationRef[];
    onProgress?: SendProgressCallback;
    /**
     * Caption edited in the picker (Telegram HTML); replaces the generated one when set.
     */
    captionHtml?: string;
    /**
     * Whether the picker requested a media spoiler.
     */
    hasSpoiler?: boolean;
    /**
     * Whether Telegram should show the caption above the media.
     */
    captionAbove?: boolean;
}

/**
 * Result plus the destinations that succeeded (for recents).
 */
export interface MultiDestinationSendResult {
    result: SendPostResult;
    succeeded: DestinationRef[];
}

/**
 * Validates untrusted refs from a runtime message, dropping malformed ones and duplicates (first wins).
 *
 * @param raw - Untrusted destination list.
 * @returns Valid destinations, in order.
 */
export function dedupeDestinationRefs(raw: unknown): DestinationRef[] {
    const list = Array.isArray(raw) ? raw : [];
    const seen = new Set<string>();
    const refs: DestinationRef[] = [];

    for (const entry of list) {
        const ref = sanitizeDestinationRef(entry);

        if (!ref || seen.has(getDestinationRefKey(ref))) {
            continue;
        }

        seen.add(getDestinationRefKey(ref));
        refs.push(ref);
    }

    return refs;
}

/**
 * Runs every target in order. Consecutive sends from the same Telegram account are spaced out,
 * a FLOOD_WAIT skips the remaining sends of that account, and one failure never cancels the rest.
 *
 * @param options - Targets, progress callback and sleep helper.
 * @returns The summarized result and the destinations that succeeded.
 */
export async function runPublishTargets(options: PublishRunnerOptions): Promise<MultiDestinationSendResult> {
    const { targets, onProgress } = options;
    const isMulti = targets.length > 1;
    const outcomes: DestinationSendOutcome[] = [];
    const succeeded: DestinationRef[] = [];
    const floodWaits = new Map<string, number>();
    let firstFloodWaitSeconds: number | undefined;

    for (let index = 0; index < targets.length; index++) {
        const target = targets[index];
        const accountId = target.ref.type === DestinationRefType.TELEGRAM_PEER ? target.ref.connectionId : null;
        const resolved = await target.resolve();
        const floodWaitSeconds = accountId !== null ? floodWaits.get(accountId) : undefined;

        if (floodWaitSeconds !== undefined) {
            outcomes.push({
                label: resolved.label,
                ok: false,
                error: formatTelegramUserError({ code: TelegramUserErrorCode.FLOOD_WAIT, waitSeconds: floodWaitSeconds })
            });
            continue;
        }

        if (!resolved.sender) {
            outcomes.push({ label: resolved.label, ok: false, error: resolved.error ?? t("errorDestinationNotSupported") });
            continue;
        }

        const destinationProgress: SendProgressCallback | undefined = onProgress && isMulti
            ? (update) => onProgress({
                ...update,
                message: t("progressDestinationPrefix", [String(index + 1), String(targets.length), resolved.label, update.message])
            })
            : onProgress;

        const result = await target.send(resolved.sender, destinationProgress);

        outcomes.push({
            label: resolved.label,
            ok: result.ok,
            error: result.ok ? undefined : result.error,
            state: result.state,
            privacyApplied: result.privacyApplied,
            stickersApplied: result.stickersApplied
        });

        if (result.ok) {
            succeeded.push(target.ref);
        } else
        if (result.floodWaitSeconds !== undefined && accountId !== null) {
            floodWaits.set(accountId, result.floodWaitSeconds);
            firstFloodWaitSeconds ??= result.floodWaitSeconds;
            console.debug("[send] flood wait %ds, skipping remaining destinations of account %s", result.floodWaitSeconds, accountId);
        } else
        if (result.floodWaitSeconds !== undefined) {
            firstFloodWaitSeconds ??= result.floodWaitSeconds;
        }

        const next = targets[index + 1];
        const nextSameAccount = accountId !== null
            && next?.ref.type === DestinationRefType.TELEGRAM_PEER
            && next.ref.connectionId === accountId;

        if (nextSameAccount && !floodWaits.has(accountId)) {
            await options.sleep(TelegramUserSendDelayMs);
        }
    }

    console.debug("[send] %d of %d destinations succeeded", succeeded.length, targets.length);

    return { result: summarizeOutcomes(outcomes, firstFloodWaitSeconds), succeeded };
}

/**
 * Sends one social post to every destination in order. Media is downloaded once and reused.
 *
 * @param params - What to send and where.
 * @param deps - Resolution, media prefetch and sleep helpers.
 * @returns The summarized result and the destinations that succeeded.
 */
export async function sendToDestinations(
    params: MultiDestinationSendParams,
    deps: MultiDestinationSendDeps
): Promise<MultiDestinationSendResult> {
    const { destinations, onProgress } = params;
    const isMulti = destinations.length > 1;
    const post = isMulti && params.post && params.post.media.length > 0
        ? await deps.prefetchMedia(params.post, onProgress)
        : params.post;
    const targets: PublishRunnerTarget[] = destinations.map((ref) => ({
        ref,
        resolve: () => deps.resolveDestination(ref),
        send: (sender, destinationProgress) => post
            ? params.platform.sendPost(sender, post, destinationProgress, params.captionHtml, params.hasSpoiler, params.captionAbove)
            : sender.sendLink(params.normalizedUrl)
    }));

    return runPublishTargets({
        targets,
        onProgress,
        sleep: (ms) => deps.sleep(ms)
    });
}

/**
 * Downloads every remote media item once so all destinations reuse the same bytes.
 * Items that fail to download are left as-is; each sender retries them on its own.
 *
 * @param post - Post whose media is downloaded.
 * @param onProgress - Download progress callback.
 * @returns Post with the prefetched bytes.
 */
export async function prefetchPostMedia(
    post: FetchedSocialPost,
    onProgress?: SendProgressCallback
): Promise<FetchedSocialPost> {
    const media = [];

    for (let index = 0; index < post.media.length; index++) {
        const item = post.media[index];

        if (resolveLocalMediaBlob(item)) {
            media.push(item);
            continue;
        }

        try {
            const prefetchedBlob = await fetchBlobWithProgress(getMediaDownloadUrl(item), (loaded, total) => {
                onProgress?.(formatDownloadProgressMessage(index + 1, post.media.length, loaded, total));
            });

            media.push({ ...item, prefetchedBlob });
        } catch (err) {
            console.debug("[send] media prefetch failed, senders will retry: %O", err);
            media.push(item);
        }
    }

    return { ...post, media };
}

function summarizeOutcomes(outcomes: DestinationSendOutcome[], floodWaitSeconds?: number): SendPostResult {
    const failures = outcomes.filter((outcome) => !outcome.ok);

    if (outcomes.length === 1) {
        return { ok: outcomes[0].ok, error: outcomes[0].error, outcomes, floodWaitSeconds };
    }

    if (failures.length === 0) {
        return { ok: true, outcomes };
    }

    return {
        ok: false,
        error: t("sentPartialSummary", [
            String(outcomes.length - failures.length),
            String(outcomes.length),
            failures.map((failure) => `${failure.label} (${failure.error ?? t("sendFailed")})`).join("; ")
        ]),
        outcomes,
        floodWaitSeconds
    };
}
