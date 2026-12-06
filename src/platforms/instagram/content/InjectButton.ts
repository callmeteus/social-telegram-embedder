import { isExtensionContextValid, sendRuntimeMessage } from "../../../core/extension";
import { RuntimeMessageType } from "../../../core/types/Messages";
import { t } from "../../../core/i18n/I18n";
import { isConfigReady, loadConfig } from "../../../core/storage/Storage";
import { createTelegramIconElement } from "../../../content/icons/TelegramIcon";
import { offloadSnapshotMediaBlobs } from "../../../content/media/BlobSnapshotTransfer";
import { dismissProgressToast, openOptionsPage, showToast, updateProgressToast } from "../../../content/ui/Toast";
import {
    getDestinationsKey,
    showDestinationPicker,
    showSendResultToast,
    type PickedDestination
} from "../../../content/ui/picker";
import { buildCaptionDraftHtml } from "../../../core/telegram/Caption";
import { registerPendingSend, takePendingSend, wasRecentlySent } from "../../../content/send/PendingSend";
import { isSendPostAccepted, type SendPostResponse } from "../../../core/types/Results";
import { SocialPlatformId } from "../../types";
import { resolveInstagramMedia } from "./InstagramMedia";
import {
    buildInstagramSnapshot,
    extractInstagramAuthorHandle,
    extractInstagramCaptionText,
    extractInstagramPostUrl,
    findInstagramActionBar,
    findInstagramPostRoot,
    findInstagramShareControls
} from "./PostDom";
import { buildInstagramCaptionText } from "../text/InstagramCaption";

/** Marker set on an action bar after its send button has been injected. */
export const INSTAGRAM_INJECTED_ATTR = "data-x2tg-instagram-injected";

/**
 * Injects a Telegram send button into the action bar of each visible Instagram post or reel.
 *
 * @param root - Subtree to scan.
 */
export function injectInstagramContent(root: ParentNode = document): void {
    for (const shareControl of findInstagramShareControls(root)) {
        const actionBar = findInstagramActionBar(shareControl);

        if (!actionBar || actionBar.getAttribute(INSTAGRAM_INJECTED_ATTR) === "true") {
            continue;
        }

        if (actionBar.querySelector(".x2tg-send-button--instagram")) {
            actionBar.setAttribute(INSTAGRAM_INJECTED_ATTR, "true");
            continue;
        }

        const postRoot = findInstagramPostRoot(actionBar);
        const postUrl = extractInstagramPostUrl(postRoot);

        if (!postUrl) {
            continue;
        }

        shareControl.insertAdjacentElement("afterend", buildSendButton(postRoot, postUrl));
        actionBar.setAttribute(INSTAGRAM_INJECTED_ATTR, "true");
    }
}

/**
 * Builds a Telegram-branded control that sits beside Instagram's Share action.
 * Instagram's own Share icon is also a paper plane, so the brand mark keeps them distinct.
 */
function buildSendButton(postRoot: Element, postUrl: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.add("x2tg-send-button", "x2tg-send-button--instagram");
    button.setAttribute("aria-label", t("sendToTelegram"));
    button.title = t("sendToTelegram");
    button.appendChild(createTelegramIconElement(24));

    button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleSendClick(postRoot, postUrl);
    });

    return button;
}

/**
 * Opens the destination picker with the caption text captured from the post.
 */
async function handleSendClick(postRoot: Element, postUrl: string): Promise<void> {
    if (!isExtensionContextValid()) {
        showToast(t("extensionContextInvalidated"), "info");
        return;
    }

    const config = await loadConfig();

    if (!isConfigReady(config)) {
        showToast(t("configureExtension"), "error");
        openOptionsPage();
        return;
    }

    const captionText = buildInstagramCaptionText(
        extractInstagramCaptionText(postRoot),
        extractInstagramAuthorHandle(postRoot)
    );

    showDestinationPicker({
        config,
        platformId: SocialPlatformId.INSTAGRAM,
        initialCaptionHtml: buildCaptionDraftHtml(captionText, postUrl),
        onSend: (destinations, captionHtml) => {
            void sendToDestinations(destinations, postUrl, captionHtml, postRoot);
        }
    });
}

/**
 * Sends the captured media and source link, or a link-only message with a clear status.
 */
async function sendToDestinations(
    destinations: PickedDestination[],
    postUrl: string,
    captionHtml: string,
    postRoot: Element
): Promise<void> {
    const dedupeKey = `${getDestinationsKey(destinations)}:${postUrl}`;

    if (wasRecentlySent(dedupeKey)) {
        showToast(t("waitBeforeResend"), "info");
        return;
    }

    const requestId = crypto.randomUUID();
    // Show feedback first: the media lookup and page reads both take a moment.
    updateProgressToast(requestId, t("preparingSend"));
    const snapshot = buildInstagramSnapshot(postRoot, postUrl);
    const media = await resolveInstagramMedia(snapshot.media, postUrl);
    const payloadSnapshot = await offloadSnapshotMediaBlobs({
        ...snapshot,
        media
    }, requestId);

    if (media.length === 0) {
        updateProgressToast(requestId, t("instagramLinkOnly"));
    }

    registerPendingSend(requestId, { dedupeKey, destinations });

    const response = await sendRuntimeMessage<SendPostResponse>({
        type: RuntimeMessageType.SEND_POST,
        platformId: SocialPlatformId.INSTAGRAM,
        requestId,
        destinations: destinations.map((destination) => destination.ref),
        postUrl,
        postSnapshot: payloadSnapshot,
        captionHtml
    });

    if (response === undefined) {
        takePendingSend(requestId);
        dismissProgressToast(requestId);
        showToast(t("extensionContextInvalidated"), "info");
        return;
    }

    if (!isSendPostAccepted(response)) {
        takePendingSend(requestId);
        dismissProgressToast(requestId);
        showSendResultToast(response, destinations);
    }
}
