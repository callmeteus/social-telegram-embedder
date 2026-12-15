/**
 * Selector for an X post article, covering timeline and detail layouts.
 */
export const X_POST_ARTICLE_SELECTOR = 'article[data-testid="tweet"], article[role="article"], div[role="link"][data-href*="/status/"], [role="article"][data-href*="/status/"]';

/**
 * Attribute marking a post that already received the send button.
 *
 * @returns The value, or null when unavailable.
 */
export const INJECTED_POST_ATTR = "data-x2tg-injected";

/**
 * Attribute marking a post whose action bar already received the button.
 *
 * @returns The value, or null when unavailable.
 */
export const INJECTED_ACTION_BAR_ATTR = "data-x2tg-action-bar-injected";

/**
 * Finds the tweet post container for an action bar, including non-article timeline layouts.
 *
 * @param actionBar - Action Bar.
 * @returns The value, or null when unavailable.
 */
export function findTweetPostRootFromActionBar(actionBar: Element): Element | null {
    const article = actionBar.closest(X_POST_ARTICLE_SELECTOR);

    if (article) {
        return article;
    }

    let node: Element | null = actionBar;

    while (node) {
        if (node.matches(X_POST_ARTICLE_SELECTOR)) {
            return node;
        }

        const hasTweetText = node.querySelector('[data-testid="tweetText"], .whitespace-pre-wrap') !== null;
        const hasStatusLink = node.querySelector('a[href*="/status/"], [data-href*="/status/"]') !== null
            || node.getAttribute("data-href")?.includes("/status/") === true;

        if (hasTweetText && hasStatusLink) {
            return node;
        }

        node = node.parentElement;
    }

    return null;
}

/**
 * Collects tweet action bars inside a DOM subtree.
 *
 * @param root - Root.
 * @returns Matching items.
 */
export function collectTweetActionBars(root: ParentNode): Element[] {
    if (root instanceof Element && isTweetActionBar(root)) {
        return [root];
    }

    if (!(root instanceof Element || root instanceof Document || root instanceof DocumentFragment)) {
        return [];
    }

    return Array.from(root.querySelectorAll('[role="group"]')).filter(isTweetActionBar);
}

/**
 * Detects X/Twitter action toolbars across timeline and detail layouts.
 *
 * @param element - Target element.
 * @returns True when the condition holds.
 */
export function isTweetActionBar(element: Element): boolean {
    if (element.getAttribute("role") !== "group") {
        return false;
    }

    const hasReply = element.querySelector('[data-testid="reply"], [data-engagement-action="reply"]') !== null;
    const hasRetweet = element.querySelector('[data-testid="retweet"], [data-engagement-action="retweet"]') !== null;

    // Compact bars (saved items/history) may drop reply/retweet and keep only
    // like/bookmark/share, so three distinct actions are enough on their own.
    if (!hasReply || !hasRetweet) {
        if (countDistinctActionControls(element) < 3) {
            return false;
        }
    }

    const ariaLabel = element.getAttribute("aria-label")?.toLowerCase() ?? "";

    if (
        ariaLabel.includes("respost")
        || ariaLabel.includes("repost")
        || ariaLabel.includes("curtida")
        || ariaLabel.includes("like")
        || ariaLabel.includes("visualiza")
        || ariaLabel.includes("view")
    ) {
        return true;
    }

    return countActionSlots(element) >= 3;
}

/**
 * Finds the most specific action bar inside a post container.
 *
 * @param postElement - Post Element.
 * @returns The value, or null when unavailable.
 */
export function findActionBar(postElement: Element): Element | null {
    const candidates = Array.from(postElement.querySelectorAll('[role="group"]'))
        .filter(isTweetActionBar);

    if (candidates.length === 0) {
        return null;
    }

    return candidates.sort((left, right) => left.children.length - right.children.length)[0];
}

/**
 * Finds the native share button across X layout variants.
 *
 * @param scope - Scope.
 * @returns The value, or null when unavailable.
 */
export function findShareButton(scope: Element): HTMLButtonElement | null {
    const byTestId = scope.querySelector('[data-testid="share"], [data-engagement-action="share"]');

    if (byTestId instanceof HTMLButtonElement) {
        return byTestId;
    }

    for (const button of Array.from(scope.querySelectorAll("button[aria-label]"))) {
        if (!(button instanceof HTMLButtonElement)) {
            continue;
        }

        const label = button.getAttribute("aria-label")?.toLowerCase() ?? "";

        if (label.includes("compartilhar") || label.includes("share post") || label === "share") {
            return button;
        }
    }

    return null;
}

/**
 * Walks up from a control button to the slot wrapper that is a direct child of the action bar.
 *
 * @param button - Button.
 * @param actionBar - Action Bar.
 * @returns The value, or null when unavailable.
 */
export function resolveActionSlot(button: HTMLButtonElement, actionBar: Element): HTMLElement | null {
    let slot: HTMLElement | null = button.parentElement;

    while (slot && slot.parentElement && slot.parentElement !== actionBar) {
        slot = slot.parentElement;
    }

    if (slot?.parentElement === actionBar) {
        return slot;
    }

    return button.parentElement;
}

/**
 * Resolves where to insert the Telegram button relative to the share control.
 *
 * @param actionBar - Action Bar.
 * @returns The value, or null when unavailable.
 */
export function findShareInsertAnchor(actionBar: Element): Element | null {
    const shareButton = findShareButton(actionBar);

    if (!shareButton) {
        return null;
    }

    return resolveActionSlot(shareButton, actionBar);
}

/**
 * Resolves an action slot wrapper to the button inside it. The 2026 layout marks the slot
 * wrapper div/span with data-engagement-action and puts the real button inside.
 *
 * @param element - Action slot wrapper or button.
 * @returns The button, or null when there is none.
 */
export function asButton(element: Element | null): HTMLButtonElement | null {
    if (element instanceof HTMLButtonElement) {
        return element;
    }

    const inner = element?.querySelector("button");

    return inner instanceof HTMLButtonElement ? inner : null;
}

function countActionSlots(group: Element): number {
    return Array.from(group.children).filter((child) => containsActionControl(child)).length;
}

function containsActionControl(element: Element): boolean {
    return countDistinctActionControls(element) > 0;
}

function countDistinctActionControls(element: Element): number {
    let count = 0;

    for (const action of ["reply", "retweet", "like", "bookmark", "share"]) {
        if (element.getAttribute("data-testid") === action
            || element.getAttribute("data-engagement-action") === action
            || element.querySelector(`[data-testid="${action}"], [data-engagement-action="${action}"]`)) {
            count += 1;
        }
    }

    if (element.getAttribute("data-testid") === "removeBookmark" || element.querySelector('[data-testid="removeBookmark"]')) {
        count += 1;
    }

    if (count === 0 && findShareButton(element)) {
        count += 1;
    }

    return count;
}
