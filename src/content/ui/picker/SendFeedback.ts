import { t } from "../../../core/i18n/I18n";
import type { SendPostResult } from "../../../core/types/Results";
import { morphProgressToast, showToast } from "../Toast";

/**
 * Shows the result of a send: the destination name for one, a count or a failure summary for several.
 * When a progress toast for the request is still on screen, it morphs into the result in place.
 */
export function showSendResultToast(
    response: SendPostResult | null,
    destinations: readonly { label: string }[],
    requestId?: string
): void {
    if (response?.warning) {
        showToast(response.warning, "info");
    }

    const variant: "success" | "error" = response?.ok ? "success" : "error";
    let message: string;

    if (!response?.ok) {
        message = response?.error ?? t("sendFailed");
    } else if (destinations.length === 1) {
        message = t("sentToChannel", destinations[0].label);
    } else {
        message = t("sentToDestinations", String(destinations.length));
    }

    if (requestId && morphProgressToast(requestId, message, variant)) {
        return;
    }

    showToast(message, variant);
}
