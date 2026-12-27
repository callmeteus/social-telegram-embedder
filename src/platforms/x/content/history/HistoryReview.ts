import { isExtensionContextValid } from "../../../../core/extension";
import { t } from "../../../../core/i18n/I18n";
import { isConfigReady, loadConfig } from "../../../../core/storage/Storage";
import { buildCaptionDraftHtml } from "../../../../core/telegram/Caption";
import { SEND_TO_TELEGRAM_ICON_PATH } from "../../../../content/icons/TelegramIcon";
import { SendPostOutcome, sendPostToDestinations } from "../../../../content/send/SendPost";
import { waitForSendDone } from "../../../../content/send/SendOutcomeBus";
import { openOptionsPage, showToast } from "../../../../content/ui/Toast";
import { showDestinationPicker, type PickedDestination } from "../../../../content/ui/picker";
import { extractTweetUrlFromElement } from "../../url/FixupxUrl";
import { getPlatformSiteForUrl } from "../../../site";
import { SocialPlatformId } from "../../../types";
import { asButton, findActionBar } from "../ActionBar";
import { isXPostProtected } from "../XPostSnapshot";
import { buildHistorySnapshot } from "./HistoryCard";
import { HistoryReviewPanel } from "./HistoryReviewPanel";
import { collectHistoryPosts, expandHistoryFeed, hasHistoryLoadingIndicator, HistoryReviewQueue, X_HISTORY_POST_SELECTOR, type HistoryQueueEntry } from "./HistoryReviewQueue";

/** How often the page is scanned for new posts and the next post is picked. */
const SCAN_INTERVAL_MS = 700;
/** Consecutive scans without new posts before the history is considered finished. */
const END_AFTER_IDLE_SCANS = 8;
/** Consecutive scans with no new posts, no scroll movement and no loading spinner before finishing. */
const END_AFTER_STALLED_SCANS = 3;
/** Class of the launcher button at the top of the page. */
const LAUNCHER_CLASS = "x2tg-history-launcher";
/** Modifier used when the page header is not available and the launcher floats instead. */
const LAUNCHER_FLOATING_CLASS = "x2tg-history-launcher--floating";
/** Class of the post currently being reviewed. */
const CURRENT_POST_CLASS = "x2tg-history-current";
/** Class of a post already answered, kept out of the history list. */
const REVIEWED_POST_CLASS = "x2tg-history-reviewed";

let activeSession: HistoryReviewSession | null = null;

/**
 * Places the "review history" button next to the page title ("História" on the history page),
 * falling back to a floating pill when the header is not available. Runs once per page render.
 */
export function installHistoryReview(): void {
    if (!document.body || !isXPage()) {
        return;
    }

    if (!isHistoryPage()) {
        document.querySelector<HTMLElement>(`.${LAUNCHER_CLASS}`)?.remove();
        activeSession?.stop();
        return;
    }

    const existing = document.querySelector<HTMLElement>(`.${LAUNCHER_CLASS}`);
    const host = findPageTitleHost();

    if (existing?.isConnected && host && existing.parentElement === host.container) {
        positionBesideTitle(existing, host);
        return;
    }

    const launcher = existing ?? buildLauncher();

    if (host) {
        launcher.classList.remove(LAUNCHER_FLOATING_CLASS);

        if (launcher.parentElement !== host.container) {
            host.container.appendChild(launcher);
        }

        positionBesideTitle(launcher, host);
        return;
    }

    launcher.classList.add(LAUNCHER_FLOATING_CLASS);
    launcher.removeAttribute("style");

    if (launcher.parentElement !== document.body) {
        document.body.appendChild(launcher);
    }
}

function buildLauncher(): HTMLElement {
    const launcher = document.createElement("div");
    const button = document.createElement("button");

    launcher.className = LAUNCHER_CLASS;
    button.type = "button";
    button.className = "x2tg-history-launcher__button";
    button.append(buildTelegramIcon(), document.createTextNode(t("historyModeOpen")));
    button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void openHistoryReview();
    });

    launcher.appendChild(button);

    return launcher;
}

/** Page title group where the launcher lives, and the title it sits next to. */
interface PageTitleHost {
    container: HTMLElement;
    title: HTMLElement;
}

/**
 * Finds the container of the page title, so the button can sit right after it.
 * Covers the legacy layout (title heading inside the primary column) and the new
 * page header (`header[data-page-header]` with an `h1` title).
 */
export function findPageTitleHost(): PageTitleHost | null {
    const scope = document.querySelector('header[data-page-header], [data-testid="primaryColumn"]')
        ?? document.querySelector("main")
        ?? document;
    const heading = scope.querySelector('h1, h2[role="heading"], [role="heading"]');

    if (!(heading instanceof HTMLElement)) {
        return null;
    }

    const container = heading.parentElement?.parentElement ?? heading.parentElement;

    return container instanceof HTMLElement ? { container, title: heading } : null;
}

/**
 * Absolutely positions the launcher right after the title text, inside the title group.
 */
function positionBesideTitle(launcher: HTMLElement, host: PageTitleHost): void {
    if (window.getComputedStyle(host.container).position === "static") {
        host.container.style.position = "relative";
    }

    launcher.style.top = `${host.title.offsetTop + host.title.offsetHeight / 2}px`;
    launcher.style.transform = "translateY(-50%)";
    launcher.style.left = `${host.title.offsetLeft + host.title.offsetWidth + 10}px`;
}

function buildTelegramIcon(): SVGSVGElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", SEND_TO_TELEGRAM_ICON_PATH);
    svg.appendChild(path);

    return svg;
}

/**
 * Starts the review: picks the channel first, then walks the loaded history asking yes or no.
 */
export async function openHistoryReview(): Promise<void> {
    if (!isXPage() || !isHistoryPage()) {
        return;
    }

    if (activeSession) {
        activeSession.restart();
        return;
    }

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

    showDestinationPicker({
        config,
        platformId: SocialPlatformId.X,
        hideCaption: true,
        title: t("historyModeChooseChannel"),
        sendLabel: t("historyModeStart"),
        initialCaptionHtml: "",
        onSend: (destinations) => {
            startSession(destinations);
        }
    });
}

/**
 * True only on X/Twitter pages; every platform's content injection runs on every page.
 */
function isXPage(): boolean {
    return getPlatformSiteForUrl(window.location.href)?.id === SocialPlatformId.X;
}

/**
 * True only on the history page (https://x.com/i/history), where the launcher belongs.
 */
export function isHistoryPage(): boolean {
    return /^\/i\/history\/?$/.test(window.location.pathname);
}

/**
 * Safe distance from the viewport top to place a post. It never goes below the measured top
 * bar, and never below 128px, which covers X's stacked title and tabs rows even when the
 * measurement cannot see them.
 */
function readTopLimit(): number {
    return Math.max(readTopBarHeight() + 8, 128);
}

/**
 * Bottom edge of the pinned top bar, so content is never scrolled behind it. The history and
 * bookmarks pages stack a title row and a tabs row, so every pinned ancestor counts, and the
 * element at the top of the viewport is probed too in case the header is not an ancestor.
 */
function readTopBarHeight(): number {
    let pinnedBottom = 0;

    const collect = (start: Element | null): void => {
        let node: HTMLElement | null = start instanceof HTMLElement ? start : null;

        while (node && node !== document.body) {
            const style = window.getComputedStyle(node);

            if (style.position === "sticky" || style.position === "fixed") {
                const rect = node.getBoundingClientRect();
                const nearTop = rect.top <= 8 || (rect.top <= 120 && rect.height <= 220);

                if (nearTop && rect.bottom > 0 && rect.bottom <= window.innerHeight / 2) {
                    pinnedBottom = Math.max(pinnedBottom, rect.bottom);
                }
            }

            node = node.parentElement;
        }
    };

    collect(document.querySelector(`.${LAUNCHER_CLASS}`)?.parentElement ?? null);
    collect(document.elementFromPoint(Math.round(window.innerWidth / 2), 2));

    return pinnedBottom > 0 ? Math.round(pinnedBottom) : 56;
}

/**
 * Moves the page so the post lands in the band below the top bar. The scroll is instant on
 * purpose: X re-renders the timeline while a smooth scroll is still running and the post ends up
 * behind the header. When the window is not the scroller, the nearest scrollable ancestor is.
 */
function scrollPostIntoBand(element: Element, delta: number): void {
    if (Math.abs(delta) < 1) {
        return;
    }

    const before = window.scrollY;

    window.scrollBy({ top: delta, behavior: "auto" });

    if (window.scrollY !== before) {
        return;
    }

    let node = element.parentElement;

    while (node) {
        const style = window.getComputedStyle(node);

        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
            node.scrollTop += delta;
            return;
        }

        node = node.parentElement;
    }
}

/**
 * True when the bookmark button shows a saved post, so clicking it removes the post from the
 * saved items. Unsaved posts are never bookmarked by the history walk.
 */
export function shouldUnbookmark(button: Element): boolean {
    if (button.getAttribute("data-testid") === "removeBookmark") {
        return true;
    }

    const label = (button.getAttribute("aria-label") ?? button.getAttribute("title") ?? "").toLowerCase();

    if (button.getAttribute("aria-pressed") === "true") {
        return true;
    }

    if (label.includes("remove") || label.includes("remover") || label.includes("desfazer")) {
        return true;
    }

    // Last resort: X paints the saved bookmark icon with the accent color.
    const icon = button.querySelector("svg");

    return icon ? window.getComputedStyle(icon).color === "rgb(29, 155, 240)" : false;
}

/**
 * Presses an element the way a person would. Reaching X needs the pointer and mouse sequence,
 * not just a click: its handlers listen to the press events.
 */
export function pressElement(element: HTMLElement): void {
    // Click only, no synthetic pointer sequence: X's post container navigates on
    // pointerup, and a synthetic pointerup reaching it opens the post before the
    // click can toggle the button. A plain click toggles X's action buttons.
    element.click();
}

/**
 * Presses a button inside a post without letting X navigate to that post. X's post
 * container handler reads data-href off the container when a bubbling click reaches
 * it, and its bookmark handler does not stop propagation, so the attribute is taken
 * away for the (synchronous) press and restored right after.
 */
export function pressElementWithoutPostNavigation(post: Element, button: HTMLElement): void {
    const href = post.getAttribute("data-href");

    if (href !== null) {
        post.removeAttribute("data-href");
    }

    try {
        pressElement(button);
    } finally {
        if (href !== null) {
            post.setAttribute("data-href", href);
        }
    }
}

function startSession(destinations: PickedDestination[]): void {
    activeSession?.stop();

    const session = new HistoryReviewSession(destinations, () => {
        if (activeSession === session) {
            activeSession = null;
        }
    });

    activeSession = session;
    session.start();
}

/** Result of answering one post in the history walk. */
type AnswerOutcome =
    | { status: "skipped" }
    | { status: "sent" }
    | { status: "duplicate" }
    | { status: "invalidated" }
    | { status: "failed"; error: string | null; floodWaitSeconds: number | null };

function describeAnswerOutcome(outcome: AnswerOutcome): string {
    if (outcome.status === "skipped") {
        return t("historyModeSkipped");
    }

    if (outcome.status === "sent") {
        return t("historyModeSent");
    }

    if (outcome.status === "duplicate") {
        return t("historyModeDuplicate");
    }

    return t("historyModeSendFailed");
}

/**
 * Builds the failure of a send, reading how long Telegram asked to wait when the error is a rate
 * limit. The bot API only carries it in the message ("retry after N"); the account path also
 * sends it as a field.
 */
function toFailure(error: string | null, result?: { floodWaitSeconds?: number; error?: string }): AnswerOutcome {
    const message = error ?? result?.error ?? null;

    return {
        status: "failed",
        error: message,
        floodWaitSeconds: readRateLimitSeconds(result?.floodWaitSeconds, message)
    };
}

/**
 * Seconds Telegram asked to wait before sending again, or null when the failure is not a rate
 * limit.
 */
export function readRateLimitSeconds(floodWaitSeconds: number | undefined, error: string | null): number | null {
    if (typeof floodWaitSeconds === "number" && Number.isFinite(floodWaitSeconds) && floodWaitSeconds > 0) {
        return Math.ceil(floodWaitSeconds);
    }

    if (!error) {
        return null;
    }

    const retryAfter = error.match(/retry after\s+(\d+)/i);

    if (retryAfter?.[1]) {
        return Number.parseInt(retryAfter[1], 10);
    }

    const lower = error.toLowerCase();

    if (lower.includes("flood") || lower.includes("too many requests") || lower.includes("rate limit")) {
        return 30;
    }

    return null;
}

/**
 * One history walk: scans the timeline, asks yes or no for each post and scrolls the page to make
 * X load more posts only when nothing is left to review.
 */
class HistoryReviewSession {
    private readonly destinations: PickedDestination[];
    private readonly onStopped: () => void;
    private readonly queue = new HistoryReviewQueue();
    private readonly panel: HistoryReviewPanel;
    private current: HistoryQueueEntry | null = null;
    private highlighted: Element | null = null;
    private mediaChoice: number | null = null;
    private timer: number | null = null;
    private retryTimer: number | null = null;
    private idleScans = 0;
    private stalledScans = 0;
    private busy = false;
    private finished = false;
    private stopped = false;

    public constructor(destinations: PickedDestination[], onStopped: () => void) {
        this.destinations = destinations;
        this.onStopped = onStopped;
        this.panel = new HistoryReviewPanel({
            onYes: () => void this.answer(true),
            onNo: () => void this.answer(false),
            onClose: () => this.stop(),
            onMediaChoice: (index) => {
                this.mediaChoice = index;
            }
        });
    }

    /**
     * Mounts the panel and starts walking the history.
     */
    public start(): void {
        document.body.appendChild(this.panel.element);
        this.scan();
        this.schedule();
    }

    /**
     * Restarts a finished walk from the post currently on screen.
     */
    public restart(): void {
        if (!this.finished) {
            return;
        }

        this.finished = false;
        this.idleScans = 0;
        this.stalledScans = 0;
        this.queue.clear();
        this.panel.setFinished(false);
        this.panel.setProgress(0, 0);
        this.panel.setStatus(t("historyModeLoading"));
        this.scan();
        this.schedule();
    }

    /**
     * Stops the walk and removes every trace of it from the page.
     */
    public stop(): void {
        this.stopped = true;

        if (this.timer !== null) {
            window.clearTimeout(this.timer);
            this.timer = null;
        }

        if (this.retryTimer !== null) {
            window.clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }

        this.clearHighlight();
        this.panel.destroy();
        this.onStopped();
    }

    private schedule(): void {
        if (this.stopped) {
            return;
        }

        if (this.timer !== null) {
            window.clearTimeout(this.timer);
        }

        this.timer = window.setTimeout(() => this.scan(), SCAN_INTERVAL_MS);
    }

    /**
     * One step: pick the next post to review, or scroll the feed down when nothing is left.
     */
    private scan(): void {
        this.timer = null;

        if (this.finished || this.stopped) {
            return;
        }

        const posts = collectHistoryPosts(document);

        this.hideReviewedPosts(posts);

        const added = this.queue.add(posts);

        if (added > 0) {
            this.idleScans = 0;
        }

        if (this.current) {
            this.refreshHighlight(this.current);
            this.schedule();
            return;
        }

        if (this.queue.pendingCount > 0) {
            this.advance();
            this.schedule();
            return;
        }

        this.idleScans += 1;

        if (this.idleScans >= END_AFTER_IDLE_SCANS) {
            this.finish();
            return;
        }

        this.panel.setCard(null);
        this.panel.setStatus(t("historyModeLoading"));

        // At the bottom of the list the scroll no longer moves and X shows no loading
        // spinner: a few stalled scans mean the history ended, even if X keeps the
        // empty state mounted and never mounts another post.
        const moved = expandHistoryFeed();

        if (moved || hasHistoryLoadingIndicator(document)) {
            this.stalledScans = 0;
        } else {
            this.stalledScans += 1;
        }

        if (this.stalledScans >= END_AFTER_STALLED_SCANS) {
            this.finish();
            return;
        }

        this.schedule();
    }

    /**
     * Moves the review to the next queued post, keeping it highlighted on the page.
     */
    private advance(): void {
        const entry = this.queue.next();

        if (!entry) {
            this.current = null;
            return;
        }

        this.current = entry;
        this.mediaChoice = null;
        this.panel.setFinished(false);
        this.panel.setCard(entry.card, null);
        this.panel.setStatus(null);
        this.highlight(entry);
    }

    /**
     * Answers the post being reviewed: yes sends it to the chosen channel, no just moves on.
     * A send that did not reach Telegram keeps the post in place, so it is never lost; a rate
     * limit waits the time Telegram asked and tries again automatically.
     */
    private async answer(yes: boolean): Promise<void> {
        const entry = this.current;

        if (!entry || this.busy || this.finished || this.stopped) {
            return;
        }

        this.busy = true;
        this.panel.setBusy(true);

        const outcome: AnswerOutcome = yes ? await this.sendCard(entry) : { status: "skipped" };

        if (this.stopped) {
            return;
        }

        this.busy = false;
        this.panel.setBusy(false);

        if (outcome.status === "failed" || outcome.status === "invalidated") {
            this.keepForRetry(entry, outcome);
            return;
        }

        if (outcome.status === "sent") {
            this.queue.markSent(entry.card.url);
        }

        this.unbookmarkPost(entry);
        this.queue.answer(entry.card.url);
        this.panel.setProgress(this.queue.sentCount, this.queue.answeredCount);
        this.current = null;
        this.removeReviewedPost(entry.card.url);
        this.advance();
        this.panel.setStatus(describeAnswerOutcome(outcome));
        this.schedule();
    }

    private async sendCard(entry: HistoryQueueEntry): Promise<AnswerOutcome> {
        this.panel.setStatus(t("historyModeSending"));

        const postElement = this.findLivePost(entry.card.url, entry.element);
        const request = await sendPostToDestinations({
            platformId: SocialPlatformId.X,
            destinations: this.destinations,
            postUrl: entry.card.url,
            captionHtml: buildCaptionDraftHtml(entry.card.captionText, entry.card.url),
            postSnapshot: buildHistorySnapshot(entry.card, this.mediaChoice),
            reportDuplicate: false,
            xProtectedHint: isXPostProtected(postElement)
        });

        if (request.outcome === SendPostOutcome.DUPLICATE) {
            return { status: "duplicate" };
        }

        if (request.outcome === SendPostOutcome.INVALIDATED) {
            return { status: "invalidated" };
        }

        if (request.outcome === SendPostOutcome.REJECTED) {
            return toFailure(request.result?.error ?? null, request.result);
        }

        if (!request.requestId) {
            return { status: "sent" };
        }

        const done = await waitForSendDone(request.requestId);

        // No answer from the worker: the toast already reported what happened, and the post is
        // not counted as sent so a later review can try it again.
        if (!done) {
            return { status: "failed", error: null, floodWaitSeconds: null };
        }

        if (done.result.ok) {
            return { status: "sent" };
        }

        return toFailure(done.result.error ?? null, done.result);
    }

    /**
     * Keeps the post being reviewed after a failed send and, for a rate limit, retries it on its
     * own once the wait Telegram asked for is over.
     */
    private keepForRetry(entry: HistoryQueueEntry, outcome: AnswerOutcome): void {
        this.panel.setCard(entry.card, this.mediaChoice);

        if (outcome.status === "invalidated") {
            this.panel.setStatus(t("extensionContextInvalidated"));
            return;
        }

        if (outcome.status !== "failed") {
            return;
        }

        if (outcome.floodWaitSeconds) {
            this.scheduleRateLimitRetry(entry, outcome.floodWaitSeconds);
            return;
        }

        this.panel.setStatus(outcome.error ?? t("historyModeSendFailed"));
    }

    /**
     * Counts the wait down in the panel and answers yes again when it reaches zero.
     */
    private scheduleRateLimitRetry(entry: HistoryQueueEntry, seconds: number): void {
        if (this.retryTimer !== null) {
            window.clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }

        const total = Math.max(1, Math.ceil(seconds));
        const startedAt = Date.now();

        const tick = (): void => {
            this.retryTimer = null;

            if (this.stopped || this.finished || this.current !== entry) {
                return;
            }

            const remaining = total - Math.floor((Date.now() - startedAt) / 1000);

            if (remaining > 0) {
                this.panel.setStatus(t("historyModeRateLimitWait", String(remaining)));
                this.retryTimer = window.setTimeout(tick, 1000);
                return;
            }

            void this.answer(true);
        };

        this.panel.setStatus(t("historyModeRateLimitWait", String(total)));
        this.retryTimer = window.setTimeout(tick, 1000);
    }

    /**
     * Marks the post on the page, unless X already recycled the element into another post.
     */
    private highlight(entry: HistoryQueueEntry): void {
        this.clearHighlight();

        const element = this.findLivePost(entry.card.url, entry.element);

        if (!element) {
            return;
        }

        element.classList.add(CURRENT_POST_CLASS);
        this.highlighted = element;
        this.ensureVisible(element, true);
    }

    /**
     * Scrolls only when the post is not comfortably on screen, so stepping through the history
     * does not jump the page down a couple of posts every answer. The sticky top bar is taken
     * into account, otherwise the post lands behind it.
     */
    private ensureVisible(element: Element, force: boolean): void {
        const rect = element.getBoundingClientRect();
        const topLimit = readTopLimit();
        const comfortableBottom = window.innerHeight - 120;

        if (force) {
            if (rect.top >= topLimit && rect.top <= comfortableBottom) {
                return;
            }
        } else if (rect.top >= topLimit || rect.bottom <= topLimit) {
            // Nothing to fix: the post starts below the bar, or it is fully off screen because
            // the user scrolled away on purpose.
            return;
        }

        scrollPostIntoBand(element, rect.top - topLimit);
    }    /**
     * Re-applies the outline after X re-renders the timeline node of the post being reviewed,
     * and pulls it back out from behind the top bar if it slipped under while loading.
     */
    private refreshHighlight(entry: HistoryQueueEntry): void {
        const element = this.findLivePost(entry.card.url, entry.element);

        if (!element) {
            return;
        }

        if (this.highlighted !== element) {
            this.highlighted?.classList.remove(CURRENT_POST_CLASS);
            element.classList.add(CURRENT_POST_CLASS);
            this.highlighted = element;
        }

        this.ensureVisible(element, false);
    }

    /**
     * Hides posts already answered, so the history list shrinks as the walk advances.
     */
    private hideReviewedPosts(posts: Element[]): void {
        for (const post of posts) {
            const url = extractTweetUrlFromElement(post);

            if (url && this.queue.hasAnswered(url)) {
                post.classList.add(REVIEWED_POST_CLASS);
            }
        }
    }

    private removeReviewedPost(url: string): void {
        this.findLivePost(url, null)?.classList.add(REVIEWED_POST_CLASS);
    }

    /**
     * Clicks the post's bookmark button when the post is saved, so a concluded post leaves the
     * saved items too. A post that is not saved is left alone.
     */
    private unbookmarkPost(entry: HistoryQueueEntry): void {
        const post = this.findLivePost(entry.card.url, entry.element);

        if (!post) {
            return;
        }

        const actionBar = findActionBar(post);
        const wrapper = actionBar?.querySelector('[data-testid="removeBookmark"], [data-testid="bookmark"], [data-engagement-action="bookmark"]')
            ?? post.querySelector('[data-testid="removeBookmark"], [data-testid="bookmark"], [data-engagement-action="bookmark"]');

        // The 2026 layout marks the slot wrapper (span/div) with the action, and the
        // real button lives inside it. Pressing the wrapper opens the post instead
        // of toggling the bookmark, so always resolve to the button itself.
        const button = asButton(wrapper);

        if (button && shouldUnbookmark(button)) {
            pressElementWithoutPostNavigation(post, button);
        }
    }

    /**
     * Returns the mounted node showing the post, preferring the one captured with the card.
     */
    private findLivePost(url: string, preferred: Element | null): Element | null {
        if (preferred?.isConnected && preferred.closest('[role="dialog"]') === null
            && extractTweetUrlFromElement(preferred) === url) {
            return preferred;
        }

        for (const post of Array.from(document.querySelectorAll(X_HISTORY_POST_SELECTOR))) {
            if (post.closest('[role="dialog"]') === null && extractTweetUrlFromElement(post) === url) {
                return post;
            }
        }

        return null;
    }

    private clearHighlight(): void {
        this.highlighted?.classList.remove(CURRENT_POST_CLASS);
        this.highlighted = null;
    }

    private finish(): void {
        this.finished = true;
        this.current = null;
        this.clearHighlight();

        if (this.timer !== null) {
            window.clearTimeout(this.timer);
            this.timer = null;
        }

        this.panel.setCard(null);
        this.panel.setFinished(true);
        this.panel.setStatus(t("historyModeEnd"));
    }
}
