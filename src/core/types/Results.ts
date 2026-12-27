import type { DetectedTelegramChannel } from "../telegram/DiscoverChannels";
import type { PublishOutcomeState } from "./Publish";

/**
 * Result of a Telegram send operation.
 */
export interface SendResult {
    ok: boolean;
    error?: string;
    /**
     * Set when Telegram asked to wait before sending again (seconds).
     */
    floodWaitSeconds?: number;
    /**
     * Whether the destination published or is waiting for the user to confirm.
     */
    state?: PublishOutcomeState;
    /**
     * False when the site composer could not apply the requested audience.
     */
    privacyApplied?: boolean;
    /**
     * False when the site composer could not place every sticker.
     */
    stickersApplied?: boolean;
}

/**
 * Outcome for one destination of a send.
 */
export interface DestinationSendOutcome {
    label: string;
    ok: boolean;
    error?: string;
    state?: PublishOutcomeState;
    privacyApplied?: boolean;
    stickersApplied?: boolean;
}

/**
 * Result of SEND_POST: overall status plus one outcome per destination.
 */
export interface SendPostResult extends SendResult {
    outcomes?: DestinationSendOutcome[];
    /** Non-fatal notice about how the post was resolved (for example a private-post fallback). */
    warning?: string;
}

/**
 * Immediate reply to SEND_POST: the job is queued in the service worker and the tab can let go.
 * The outcome arrives later as SEND_POST_DONE (tab open) or as a notification (tab closed).
 */
export interface SendPostAccepted {
    accepted: true;
    requestId: string;
}

/**
 * Reply to SEND_POST: accepted and queued, or rejected before any work started.
 */
export type SendPostResponse = SendPostAccepted | SendResult;

/**
 * Type guard for {@link SendPostAccepted}.
 *
 * @param response — Response to inspect.
 * @returns The result.
 */
export function isSendPostAccepted(response: SendPostResponse | undefined): response is SendPostAccepted {
    return Boolean(response && "accepted" in response && response.accepted);
}

/**
 * Result of discovering Telegram channels from bot updates.
 */
export interface DiscoverChannelsResponse {
    ok: boolean;
    channels?: DetectedTelegramChannel[];
    error?: string;
    warning?: string;
}
