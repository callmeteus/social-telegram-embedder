import { isExtensionContextValid, sendRuntimeMessage } from "../../core/extension";
import { t } from "../../core/i18n/I18n";
import { RuntimeMessageType } from "../../core/types/Messages";
import { isSendPostAccepted, type SendPostResponse, type SendResult } from "../../core/types/Results";
import { SocialPlatformId, type SocialPostSnapshot } from "../../platforms/types";
import { offloadSnapshotMediaBlobs } from "../media/BlobSnapshotTransfer";
import { dismissProgressToast, showToast, updateProgressToast } from "../ui/Toast";
import { getDestinationsKey, showSendResultToast, type PickedDestination } from "../ui/picker";
import { registerPendingSend, takePendingSend, wasRecentlySent } from "./PendingSend";

/** How a send request ended in the tab that started it. */
export enum SendPostOutcome {
    /** The worker accepted the request; the outcome arrives later as SEND_POST_DONE. */
    SENT = "sent",
    /** The same post was just sent to the same destinations. */
    DUPLICATE = "duplicate",
    /** The extension was reloaded while the page stayed open. */
    INVALIDATED = "invalidated",
    /** The worker refused the request; the reason is already shown in a toast. */
    REJECTED = "rejected"
}

/** What {@link sendPostToDestinations} gives back: the immediate outcome and how to follow it. */
export interface SendPostRequestResult {
    outcome: SendPostOutcome;
    /** Present when the worker accepted the request, so the caller can wait for SEND_POST_DONE. */
    requestId?: string;
    /** Immediate rejection reason, when the worker refused the request. */
    result?: SendResult;
}

/** Options for {@link sendPostToDestinations}. */
export interface SendPostToDestinationsOptions {
    platformId: SocialPlatformId;
    destinations: PickedDestination[];
    postUrl: string;
    /** Caption edited in the picker (Telegram HTML), or "" for the generated one. */
    captionHtml?: string;
    hasSpoiler?: boolean;
    captionAbove?: boolean;
    /**
     * DOM snapshot captured in the page. Leave it out to let the worker resolve the post
     * itself, which is what posts with videos or truncated media grids need.
     */
    postSnapshot?: SocialPostSnapshot;
    /** When false, a recent duplicate is returned without showing the duplicate toast. */
    reportDuplicate?: boolean;
    /** Whether the X post DOM shows a protected (private) account lock. */
    xProtectedHint?: boolean;
}

/**
 * Sends one social post to the picked destinations.
 *
 * The worker answers right away and pushes the outcome later as SEND_POST_DONE, so callers only
 * learn here whether the request was accepted, duplicated or rejected.
 */
export async function sendPostToDestinations(options: SendPostToDestinationsOptions): Promise<SendPostRequestResult> {
    const dedupeKey = `${getDestinationsKey(options.destinations)}:${options.postUrl}`;

    if (wasRecentlySent(dedupeKey)) {
        if (options.reportDuplicate !== false) {
            showToast(t("waitBeforeResend"), "info");
        }

        return { outcome: SendPostOutcome.DUPLICATE };
    }

    const requestId = crypto.randomUUID();

    updateProgressToast(requestId, t("preparingSend"));

    const postSnapshot = options.postSnapshot
        ? await offloadSnapshotMediaBlobs(options.postSnapshot, requestId)
        : undefined;

    registerPendingSend(requestId, { dedupeKey, destinations: options.destinations });

    const response = await sendRuntimeMessage<SendPostResponse>({
        type: RuntimeMessageType.SEND_POST,
        platformId: options.platformId,
        requestId,
        destinations: options.destinations.map((destination) => destination.ref),
        postUrl: options.postUrl,
        postSnapshot,
        captionHtml: options.captionHtml,
        hasSpoiler: options.hasSpoiler === true,
        captionAbove: options.captionAbove === true,
        xWebSession: options.platformId === SocialPlatformId.X
            ? {
                csrfToken: readCookieValue("ct0"),
                protectedHint: options.xProtectedHint
            }
            : undefined
    });

    if (response === undefined) {
        takePendingSend(requestId);
        dismissProgressToast(requestId);

        if (isExtensionContextValid()) {
            showToast(t("extensionContextInvalidated"), "info");
        }

        return { outcome: SendPostOutcome.INVALIDATED };
    }

    if (!isSendPostAccepted(response)) {
        takePendingSend(requestId);
        dismissProgressToast(requestId);
        showSendResultToast(response, options.destinations);

        return { outcome: SendPostOutcome.REJECTED, result: response };
    }

    return { outcome: SendPostOutcome.SENT, requestId };
}

function readCookieValue(name: string): string | undefined {
    try {
        const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
        return match?.[1] ? decodeURIComponent(match[1]) : undefined;
    } catch {
        return undefined;
    }
}
