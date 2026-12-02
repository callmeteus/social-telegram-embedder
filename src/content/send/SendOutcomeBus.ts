import type { SendPostDonePayload } from "../../core/network/SendProgress";

type SendDoneListener = (payload: SendPostDonePayload) => void;

const listeners = new Map<string, SendDoneListener>();

/**
 * Delivers the final outcome of a queued send to the caller that is waiting for it. The result
 * still goes through the normal toast flow; this only lets a mode (the history review) know
 * whether the post really reached Telegram before moving on.
 */
export function publishSendDone(payload: SendPostDonePayload): void {
    const listener = listeners.get(payload.requestId);

    if (!listener) {
        return;
    }

    listeners.delete(payload.requestId);
    listener(payload);
}

/**
 * Waits for the SEND_POST_DONE of one request. Resolves null when the worker does not answer in
 * time, so a lost message never blocks the caller forever.
 */
export function waitForSendDone(requestId: string, timeoutMs = 180000): Promise<SendPostDonePayload | null> {
    return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
            listeners.delete(requestId);
            resolve(null);
        }, timeoutMs);

        listeners.set(requestId, (payload) => {
            window.clearTimeout(timer);
            resolve(payload);
        });
    });
}
