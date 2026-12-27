import { isExtensionContextValid } from "../../../core/extension";
import { t } from "../../../core/i18n/I18n";
import { isConfigReady, loadConfig } from "../../../core/storage/Storage";
import { SocialPlatformId } from "../../types";
import {
    extractTweetUrlFromActionBar,
    extractTweetUrlFromElement,
    tweetUrlFromPage
} from "../url/FixupxUrl";
import {
    asButton,
    collectTweetActionBars,
    findActionBar,
    findShareButton,
    findShareInsertAnchor,
    INJECTED_ACTION_BAR_ATTR,
    INJECTED_POST_ATTR,
    resolveActionSlot,
    X_POST_ARTICLE_SELECTOR
} from "./ActionBar";
import { openOptionsPage, showToast } from "../../../content/ui/Toast";
import { SEND_TO_TELEGRAM_ICON_PATH } from "../../../content/icons/TelegramIcon";
import {
    showDestinationPicker,
    type PickedDestination
} from "../../../content/ui/picker";
import { buildCaptionDraftHtml } from "../../../core/telegram/Caption";
import { sendPostToDestinations as sendPostRequest } from "../../../content/send/SendPost";
import { showTimelineMediaPicker } from "../../../content/ui/TimelineMediaPicker";
import { buildXContentPhotoViewerSnapshot, isXContentPhotoViewerContext } from "./PhotoViewer";
import {
    extractXContentTimelinePhotos,
    hasXContentVideoMedia,
    readXContentHiddenMediaCount
} from "./TimelineMedia";
import { buildXContentArticleSnapshot, extractXContentArticleCaption, isXPostProtected } from "./XPostSnapshot";
import { resolveXSendTarget, type XSendTarget } from "./SendTarget";
import { installHistoryReview } from "./history/HistoryReview";
import type { SocialPostSnapshot } from "../../types";

/**
 * Injects Telegram send buttons for X/Twitter posts.
 */
export function injectXContent(root: ParentNode = document): void {
    installHistoryReview();
    injectTimelinePosts(root);
    injectStandaloneActionBars(root);
}

function injectTimelinePosts(root: ParentNode): void {
    if (root instanceof Element && root.matches(X_POST_ARTICLE_SELECTOR)) {
        injectPostButton(root);
    }

    if (!(root instanceof Element || root instanceof Document || root instanceof DocumentFragment)) {
        return;
    }

    for (const post of Array.from(root.querySelectorAll(X_POST_ARTICLE_SELECTOR))) {
        injectPostButton(post);
    }
}

function injectStandaloneActionBars(root: ParentNode): void {
    for (const actionBar of collectTweetActionBars(root)) {
        if (actionBar.closest(X_POST_ARTICLE_SELECTOR)) {
            continue;
        }

        const postUrl = extractTweetUrlFromActionBar(actionBar) ?? tweetUrlFromPage(window.location);

        if (!postUrl) {
            continue;
        }

        injectIntoActionBar(actionBar, postUrl);
    }
}

function injectPostButton(postElement: Element): void {
    // X recycles timeline nodes on scroll: the article (and its markers) can survive
    // while its children, including our button slot, are re-rendered away. The marker
    // alone is not proof the button is still there, so require the slot itself.
    if (postElement.getAttribute(INJECTED_POST_ATTR) === "true") {
        if (postElement.querySelector(".x2tg-send-button-slot")) {
            return;
        }

        postElement.removeAttribute(INJECTED_POST_ATTR);
    }

    const actionBar = findActionBar(postElement);

    if (!actionBar) {
        return;
    }

    const postUrl = extractTweetUrlFromElement(postElement);

    if (!postUrl) {
        return;
    }

    if (injectIntoActionBar(actionBar, postUrl, postElement)) {
        postElement.setAttribute(INJECTED_POST_ATTR, "true");
    }
}

function injectIntoActionBar(
    actionBar: Element,
    postUrl: string,
    markContainer?: Element
): boolean {
    if (actionBar.querySelector(".x2tg-send-button-slot")) {
        actionBar.setAttribute(INJECTED_ACTION_BAR_ATTR, "true");
        markContainer?.setAttribute(INJECTED_POST_ATTR, "true");
        return false;
    }

    const buttonSlot = buildSendButtonSlot(actionBar, postUrl);

    if (!buttonSlot) {
        return false;
    }

    insertActionButtonSlot(actionBar, buttonSlot);
    actionBar.setAttribute(INJECTED_ACTION_BAR_ATTR, "true");
    markContainer?.setAttribute(INJECTED_POST_ATTR, "true");

    return true;
}

function buildSendButtonSlot(
    actionBar: Element,
    postUrl: string
): HTMLElement | null {
    const referenceButton = findShareButton(actionBar)
        ?? asButton(actionBar.querySelector('[data-testid="bookmark"], [data-testid="removeBookmark"], [data-engagement-action="bookmark"]'))
        ?? asButton(actionBar.querySelector('[data-testid="like"], [data-engagement-action="like"]'))
        ?? asButton(actionBar.querySelector('[data-testid="reply"], [data-engagement-action="reply"]'));

    if (!referenceButton) {
        return null;
    }

    const referenceSlot = resolveActionSlot(referenceButton, actionBar);

    if (!referenceSlot) {
        return null;
    }

    const slot = referenceSlot.cloneNode(false) as HTMLElement;
    const button = referenceButton.cloneNode(true) as HTMLButtonElement;

    prepareClonedActionButton(button);
    wireSendButton(button, postUrl);

    slot.appendChild(button);
    slot.classList.add("x2tg-send-button-slot", "x2tg-send-button-slot--x");

    return slot;
}

function prepareClonedActionButton(button: HTMLButtonElement): void {
    button.removeAttribute("data-testid");
    button.removeAttribute("id");
    button.removeAttribute("data-engagement-action");
    button.removeAttribute("data-slot");
    button.removeAttribute("data-base-ui-tooltip-trigger");
    button.removeAttribute("aria-haspopup");
    button.removeAttribute("aria-expanded");
    button.removeAttribute("role");
    button.classList.add("x2tg-send-button", "x2tg-send-button--x");
    button.setAttribute("aria-label", t("sendToTelegram"));
    button.setAttribute("title", t("sendToTelegram"));
    button.type = "button";

    for (const counter of Array.from(button.querySelectorAll('[data-testid="app-text-transition-container"]'))) {
        counter.remove();
    }

    replaceButtonIcon(button);
}

function replaceButtonIcon(button: HTMLButtonElement): void {
    const svg = button.querySelector("svg");

    if (!svg) {
        return;
    }

    const width = svg.getAttribute("width");
    const height = svg.getAttribute("height");
    const viewBox = svg.getAttribute("viewBox") ?? "0 0 24 24";

    svg.replaceChildren();
    svg.setAttribute("viewBox", viewBox);

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", SEND_TO_TELEGRAM_ICON_PATH);
    svg.appendChild(path);

    if (width) {
        svg.setAttribute("width", width);
    }

    if (height) {
        svg.setAttribute("height", height);
    }
}

function wireSendButton(button: HTMLButtonElement, fallbackPostUrl?: string): void {
    button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();

        const target = resolveXSendTarget(button, fallbackPostUrl);

        if (!target) {
            showToast(t("configureExtension"), "error");
            return;
        }

        void handleSendClick(button, target);
    });
}

async function handleSendClick(
    button: HTMLButtonElement,
    target: XSendTarget
): Promise<void> {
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

    const { postUrl, postRoot, actionBar } = target;
    const draftText = postRoot instanceof Element ? extractXContentArticleCaption(postRoot) : "";
    const protectedHint = isXPostProtected(postRoot);

    const openChannelPicker = (pendingSnapshot?: SocialPostSnapshot) => {
        showDestinationPicker({
            config,
            platformId: SocialPlatformId.X,
            initialCaptionHtml: buildCaptionDraftHtml(pendingSnapshot?.text || draftText, postUrl),
            onSend: (destinations, captionHtml, hasSpoiler, captionAbove) => {
                void sendToDestinations(destinations, postUrl, captionHtml, hasSpoiler, captionAbove, pendingSnapshot, protectedHint);
            }
        });
    };

    if (isXContentPhotoViewerContext()) {
        const viewerSnapshot = buildXContentPhotoViewerSnapshot(window.location, document, actionBar ?? undefined);
        openChannelPicker(viewerSnapshot ?? undefined);
        return;
    }

    if (postRoot instanceof Element) {
        // The DOM only carries a truncated grid ("+14") and poster frames for GIFs, so posts with
        // more media than it shows, or any video, must be resolved by the FxTwitter API.
        if (readXContentHiddenMediaCount(postRoot) > 0 || hasXContentVideoMedia(postRoot)) {
            openChannelPicker();
            return;
        }

        const timelinePhotos = extractXContentTimelinePhotos(postRoot);

        if (timelinePhotos.length >= 2) {
            showTimelineMediaPicker(
                timelinePhotos,
                () => {
                    openChannelPicker(buildXContentArticleSnapshot(postRoot, timelinePhotos.map((photo) => photo.sendUrl)));
                },
                (photoUrl) => {
                    openChannelPicker(buildXContentArticleSnapshot(postRoot, [photoUrl]));
                },
                SocialPlatformId.X,
                (selectedPhotoUrls) => {
                    openChannelPicker(buildXContentArticleSnapshot(postRoot, selectedPhotoUrls));
                }
            );
            return;
        }

        if (timelinePhotos.length === 1) {
            openChannelPicker(buildXContentArticleSnapshot(postRoot, [timelinePhotos[0].sendUrl]));
            return;
        }
    }

    openChannelPicker();
}

async function sendToDestinations(
    destinations: PickedDestination[],
    postUrl: string,
    captionHtml: string,
    hasSpoiler: boolean,
    captionAbove: boolean,
    pendingSnapshot?: SocialPostSnapshot,
    xProtectedHint?: boolean
): Promise<void> {
    const photoViewerSnapshot = pendingSnapshot ?? buildXContentPhotoViewerSnapshot(window.location, document);

    await sendPostRequest({
        platformId: SocialPlatformId.X,
        destinations,
        postUrl,
        captionHtml,
        hasSpoiler,
        captionAbove,
        postSnapshot: photoViewerSnapshot ?? undefined,
        xProtectedHint: xProtectedHint === true
    });
}

function insertActionButtonSlot(actionBar: Element, buttonSlot: HTMLElement): void {
    const shareSlot = findShareInsertAnchor(actionBar);

    if (shareSlot) {
        shareSlot.insertAdjacentElement("afterend", buttonSlot);
        return;
    }

    actionBar.appendChild(buttonSlot);
}
