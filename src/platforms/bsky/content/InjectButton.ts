import { isExtensionContextValid, sendRuntimeMessage } from "../../../core/extension";
import { RuntimeMessageType } from "../../../core/types/Messages";
import { t } from "../../../core/i18n/I18n";
import { isConfigReady, loadConfig } from "../../../core/storage/Storage";
import { SocialPlatformId } from "../../types";
import { SEND_TO_TELEGRAM_ICON_PATH } from "../../../content/icons/TelegramIcon";
import { buildCaptionDraftHtml } from "../../../core/telegram/Caption";
import { dismissProgressToast, openOptionsPage, showToast, updateProgressToast } from "../../../content/ui/Toast";
import {
    getDestinationsKey,
    showDestinationPicker,
    showSendResultToast,
    type PickedDestination
} from "../../../content/ui/picker";
import { registerPendingSend, takePendingSend, wasRecentlySent } from "../../../content/send/PendingSend";
import { isSendPostAccepted, type SendPostResponse } from "../../../core/types/Results";
import {
    BSKY_INJECTED_ATTR,
    bskyPostUrlFromItem,
    buildBskyCaptionText,
    buildBskySnapshot,
    findBskyActionControl,
    findBskyPostItems
} from "./BskyPostDom";

/**
 * Injects Telegram send buttons into Bluesky feed and thread posts.
 *
 * @param root Subtree to scan.
 */
export function injectBskyContent(root: ParentNode = document): void {
    for (const item of findBskyPostItems(root)) {
        injectPostButton(item);
    }
}

/**
 * Adds the send button to a single post item when it has not been injected yet.
 */
function injectPostButton(item: Element): void {
    if (item.getAttribute(BSKY_INJECTED_ATTR) === "true") {
        return;
    }

    const postUrl = bskyPostUrlFromItem(item);

    if (!postUrl) {
        return;
    }

    const slot = buildSendButtonSlot(item, postUrl);

    if (!slot) {
        return;
    }

    item.setAttribute(BSKY_INJECTED_ATTR, "true");
}

/**
 * Builds the Telegram send button by cloning the last native action control,
 * so it inherits Bluesky's own layout classes, and swapping its icon.
 */
function buildSendButtonSlot(item: Element, postUrl: string): HTMLElement | null {
    const reference = findBskyActionControl(item);

    if (!(reference instanceof HTMLElement)) {
        return null;
    }

    const button = reference.cloneNode(true) as HTMLElement;
    button.removeAttribute("id");
    button.removeAttribute("data-testid");
    button.removeAttribute("aria-label");
    button.removeAttribute("aria-haspopup");
    button.removeAttribute("aria-expanded");
    button.removeAttribute("aria-pressed");
    button.removeAttribute("title");
    button.classList.add("x2tg-send-button", "x2tg-send-button--bsky");
    button.setAttribute("aria-label", t("sendToTelegram"));
    button.setAttribute("role", "button");
    button.setAttribute("tabindex", "0");

    replaceBskyButtonIcon(button);
    wireSendButton(button, item, postUrl);

    bskyInsertAnchor(reference).insertAdjacentElement("afterend", button);

    return button;
}

/**
 * Picks where the cloned button is inserted: native action buttons in the right
 * cluster sit inside a column wrapper (icon plus hidden label slot), so inserting
 * after the bare button stacks the clone below it. In that case the wrapper
 * itself is the row slot and the clone goes next to it.
 */
function bskyInsertAnchor(reference: HTMLElement): HTMLElement {
    const wrapper = reference.parentElement;

    if (!wrapper || wrapper.tagName === "BODY") {
        return reference;
    }

    const wrapperStyle = getComputedStyle(wrapper);

    if (wrapperStyle.flexDirection === "column"
        && wrapper.querySelectorAll('button, [role="button"]').length <= 1) {
        return wrapper;
    }

    return reference;
}

/**
 * Swaps the cloned control's icon for the Telegram paper plane, keeping the
 * original svg sizing. Any leftover content (counters, labels) is dropped.
 */
function replaceBskyButtonIcon(button: HTMLElement): void {
    const referenceSvg = button.querySelector("svg");
    const svg = referenceSvg instanceof SVGSVGElement
        ? referenceSvg
        : document.createElementNS("http://www.w3.org/2000/svg", "svg");

    if (!referenceSvg) {
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "20");
        svg.setAttribute("height", "20");
        svg.setAttribute("aria-hidden", "true");
        button.appendChild(svg);
    }

    for (const child of Array.from(button.childNodes)) {
        if (child !== svg) {
            child.remove();
        }
    }

    svg.replaceChildren();
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", SEND_TO_TELEGRAM_ICON_PATH);
    svg.appendChild(path);
}

/**
 * Wires the click handler for the cloned send button.
 */
function wireSendButton(button: HTMLElement, item: Element, postUrl: string): void {
    button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleSendClick(item, postUrl);
    });
}

/**
 * Opens the destination picker with the post caption draft.
 */
async function handleSendClick(item: Element, postUrl: string): Promise<void> {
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

    const draftText = buildBskyCaptionText(item);

    showDestinationPicker({
        config,
        platformId: SocialPlatformId.BSKY,
        initialCaptionHtml: buildCaptionDraftHtml(draftText, postUrl),
        onSend: (destinations, captionHtml, hasSpoiler) => {
            void sendToDestinations(destinations, postUrl, captionHtml, hasSpoiler, item);
        }
    });
}

/**
 * Sends the post snapshot to the selected destinations. The worker falls back
 * to the public AppView when the snapshot cannot carry the media.
 */
async function sendToDestinations(
    destinations: PickedDestination[],
    postUrl: string,
    captionHtml: string,
    hasSpoiler: boolean,
    item: Element
): Promise<void> {
    const dedupeKey = `${getDestinationsKey(destinations)}:${postUrl}`;

    if (wasRecentlySent(dedupeKey)) {
        showToast(t("waitBeforeResend"), "info");
        return;
    }

    const requestId = crypto.randomUUID();
    updateProgressToast(requestId, t("preparingSend"));

    const postSnapshot = await buildBskySnapshot(item);

    // The assembled HLS video travels in the runtime message itself, like TikTok:
    // chrome.storage.session cannot hold videos above its quota.
    registerPendingSend(requestId, { dedupeKey, destinations });

    registerPendingSend(requestId, { dedupeKey, destinations });

    const response = await sendRuntimeMessage<SendPostResponse>({
        type: RuntimeMessageType.SEND_POST,
        platformId: SocialPlatformId.BSKY,
        requestId,
        destinations: destinations.map((destination) => destination.ref),
        postUrl,
        postSnapshot,
        captionHtml,
        hasSpoiler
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
