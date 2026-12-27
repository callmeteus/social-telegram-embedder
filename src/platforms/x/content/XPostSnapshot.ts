import { buildSocialPostText, SocialCaptionAuthorStyle } from "../../../core/telegram/SocialCaption";
import type { SocialMediaItem, SocialPostSnapshot } from "../../types";

/**
 * Builds a Telegram snapshot from a timeline tweet article and selected photo URLs.
 */
export function buildXContentArticleSnapshot(
    tweetArticle: Element,
    photoUrls: string[]
): SocialPostSnapshot {
    const media: SocialMediaItem[] = photoUrls.map((url) => ({
        kind: "photo",
        url
    }));

    return {
        text: extractXContentArticleCaption(tweetArticle),
        media
    };
}

/**
 * Builds caption text from a tweet article on the timeline or in a viewer.
 */
export function extractXContentArticleCaption(tweetArticle: Element | null): string {
    if (!tweetArticle) {
        return "";
    }

    const authorHandle = readXContentAuthorHandle(tweetArticle);
    const body = readXContentTweetBody(tweetArticle);

    return buildSocialPostText({
        body,
        pageName: authorHandle ?? undefined,
        authorStyle: SocialCaptionAuthorStyle.HANDLE
    });
}

/**
 * Returns true when the tweet DOM shows X's protected-account lock, so the background can warn
 * when a public fallback API had to be used for a private post.
 */
export function isXPostProtected(tweet: Element | null | undefined): boolean {
    if (!tweet) {
        return false;
    }

    const scope = tweet.querySelector('[data-testid="User-Name"]') ?? tweet;

    if (scope.querySelector('[data-testid="icon-lock"]')) {
        return true;
    }

    return Array.from(scope.querySelectorAll("[aria-label]")).some((node) => {
        const label = node.getAttribute("aria-label") ?? "";
        return /protected|protegida|privada/i.test(label);
    });
}

/**
 * Reads the author handle (or display name) X shows at the top of a tweet.
 */
export function readXContentAuthorHandle(tweetArticle: Element): string | null {
    const avatarAlt = tweetArticle.querySelector('img[alt^="@"]')?.getAttribute("alt")?.trim();

    if (avatarAlt) {
        return avatarAlt;
    }

    const fromDataHref = readHandleFromStatusHref(
        tweetArticle.getAttribute("data-href")
        ?? tweetArticle.querySelector('[data-href*="/status/"]')?.getAttribute("data-href")
    );

    if (fromDataHref) {
        return fromDataHref;
    }

    for (const anchor of Array.from(tweetArticle.querySelectorAll('[data-testid="User-Name"] a[href*="/"]'))) {
        const href = anchor.getAttribute("href") ?? "";
        const match = href.match(/^\/([^/?#]+)$/);

        if (match?.[1]) {
            return `@${match[1]}`;
        }
    }

    const displayName = tweetArticle.querySelector('[data-testid="User-Name"]')?.textContent?.trim();

    if (displayName) {
        return displayName;
    }

    return null;
}

/**
 * Reads the tweet body text, whitespace collapsed.
 */
export function readXContentTweetBody(tweetArticle: Element): string {
    const tweetText = tweetArticle.querySelector('[data-testid="tweetText"]');

    if (tweetText?.textContent?.trim()) {
        return tweetText.textContent.replace(/\s+/g, " ").trim();
    }

    for (const candidate of Array.from(tweetArticle.querySelectorAll('.whitespace-pre-wrap'))) {
        const text = candidate.textContent?.replace(/\s+/g, " ").trim();

        if (text) {
            return text;
        }
    }

    return "";
}

function readHandleFromStatusHref(href: string | null | undefined): string | null {
    const match = href?.match(/^\/([^/?#]+)\/status\/\d+/);

    return match?.[1] ? `@${match[1]}` : null;
}
