import { extractTweetUrlFromActionBar, extractTweetUrlFromElement, tweetUrlFromPage } from "../url/FixupxUrl";
import { findTweetPostRootFromActionBar } from "./ActionBar";

/** Post context resolved from the button's current position in the DOM. */
export interface XSendTarget {
    postUrl: string;
    postRoot: Element | null;
    actionBar: Element | null;
}

/**
 * Resolves the post a send button belongs to at click time.
 *
 * X recycles timeline nodes as the user scrolls, so a URL captured when the button was
 * injected can point at the previous post. Walking up from the button on every click
 * keeps the caption and the destination link attached to the post being viewed.
 */
export function resolveXSendTarget(button: Element, fallbackPostUrl?: string): XSendTarget | null {
    const actionBar = button.closest('[role="group"]') ?? null;
    const postRoot = actionBar ? findTweetPostRootFromActionBar(actionBar) : null;
    const postUrl = (postRoot ? extractTweetUrlFromElement(postRoot) : null)
        ?? (actionBar ? extractTweetUrlFromActionBar(actionBar) : null)
        ?? fallbackPostUrl
        ?? tweetUrlFromPage(window.location);

    return postUrl ? { postUrl, postRoot, actionBar } : null;
}
