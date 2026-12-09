import { X_POST_ARTICLE_SELECTOR } from "../ActionBar";
import { readHistoryCard, type HistoryCard } from "./HistoryCard";

/** Timeline posts X renders, in any of its timeline layouts. */
export const X_HISTORY_POST_SELECTOR = X_POST_ARTICLE_SELECTOR;

/** One post waiting for a yes/no answer. */
export interface HistoryQueueEntry {
    card: HistoryCard;
    /** Post element while X keeps it mounted; null once the timeline recycled it. */
    element: Element | null;
}

/**
 * Ordered queue of timeline posts awaiting a decision, de-duplicated by post URL and never
 * offering a post that was already answered.
 */
export class HistoryReviewQueue {
    private readonly pending: HistoryQueueEntry[] = [];
    private readonly known = new Set<string>();
    private readonly answeredUrls = new Set<string>();
    private answered = 0;
    private sent = 0;

    /** Posts loaded and still waiting for an answer. */
    public get pendingCount(): number {
        return this.pending.length;
    }

    /** Posts already answered (yes or no). */
    public get answeredCount(): number {
        return this.answered;
    }

    /** Posts answered with yes. */
    public get sentCount(): number {
        return this.sent;
    }

    /** True when the post was answered, so the page can keep it out of the history list. */
    public hasAnswered(url: string): boolean {
        return this.answeredUrls.has(url);
    }

    /** Counts a post as sent, for the panel progress. */
    public markSent(url: string): void {
        this.sent += 1;
    }

    /**
     * Adds the posts of a scan in DOM order, skipping answered, queued and promoted ones.
     * Returns how many were added.
     */
    public add(posts: Element[]): number {
        let added = 0;

        for (const post of posts) {
            const card = readHistoryCard(post);

            if (!card || this.known.has(card.url)) {
                continue;
            }

            this.known.add(card.url);
            this.pending.push({ card, element: post.isConnected ? post : null });
            added += 1;
        }

        return added;
    }

    /**
     * Removes and returns the next post to review.
     */
    public next(): HistoryQueueEntry | null {
        return this.pending.shift() ?? null;
    }

    /**
     * Answers the post being reviewed, so it leaves the history list.
     */
    public answer(url: string): void {
        this.answered += 1;
        this.answeredUrls.add(url);
    }

    /**
     * Drops every queued and answered post, e.g. when the session restarts.
     */
    public clear(): void {
        this.pending.length = 0;
        this.known.clear();
        this.answeredUrls.clear();
        this.answered = 0;
        this.sent = 0;
    }
}

/**
 * Collects reviewable posts from a DOM subtree, in document order.
 *
 * Posts inside a dialog (photo viewer) and posts already scrolled above the viewport are skipped:
 * the history walk moves downward, so they would only jump the page back.
 */
export function collectHistoryPosts(root: ParentNode): Element[] {
    const posts = Array.from(root.querySelectorAll(X_HISTORY_POST_SELECTOR))
        .filter((post) => isReviewableHistoryPost(post));

    if (root instanceof Element && root.matches(X_HISTORY_POST_SELECTOR) && isReviewableHistoryPost(root)) {
        posts.unshift(root);
    }

    return posts;
}

/**
 * Scrolls the timeline down by half a viewport to make X load the next posts.
 */
export function expandHistoryFeed(): void {
    window.scrollBy({ top: Math.round(window.innerHeight * 0.5), behavior: "auto" });
}

function isReviewableHistoryPost(post: Element): boolean {
    if (post.closest('[role="dialog"]')) {
        return false;
    }

    if (!post.isConnected) {
        return true;
    }

    return post.getBoundingClientRect().bottom >= 0;
}
