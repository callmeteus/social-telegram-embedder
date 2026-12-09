import type { SocialPostSnapshot } from "../../../types";
import { extractTweetUrlFromElement } from "../../url/FixupxUrl";
import {
    extractXContentTimelinePhotos,
    hasXContentVideoMedia,
    isXContentVideoPoster,
    readXContentHiddenMediaCount
} from "../TimelineMedia";
import { extractXContentArticleCaption, readXContentAuthorHandle, readXContentTweetBody } from "../XPostSnapshot";

/** Everything the history review needs from one timeline post, captured while it is mounted. */
export interface HistoryCard {
    /** Normalized post URL, also used to avoid reviewing the same post twice. */
    url: string;
    author: string | null;
    /** Body text shown in the review panel. */
    body: string;
    /** Caption text the send pipeline uses, author line included. */
    captionText: string;
    /** Images shown in the panel; for videos and GIFs this is the poster frame. */
    previewUrls: string[];
    /** Photo variants to download when sending a photo post. */
    sendUrls: string[];
    hasVideo: boolean;
    /** Attachments X did not render in the DOM (`+N` media grids). */
    hiddenMedia: number;
}

/**
 * Reads a timeline post into a history card, or null when the element has no post URL yet.
 */
export function readHistoryCard(article: Element): HistoryCard | null {
    const url = extractTweetUrlFromElement(article);

    if (!url) {
        return null;
    }

    const photos = extractXContentTimelinePhotos(article);
    const previewUrls = photos.length > 0
        ? photos.map((photo) => photo.previewUrl)
        : readVideoPosterUrls(article);

    return {
        url,
        author: readXContentAuthorHandle(article),
        body: readXContentTweetBody(article),
        captionText: extractXContentArticleCaption(article),
        previewUrls,
        sendUrls: photos.map((photo) => photo.sendUrl),
        hasVideo: hasXContentVideoMedia(article),
        hiddenMedia: readXContentHiddenMediaCount(article)
    };
}

/**
 * Builds the snapshot sent with the post, or undefined when the DOM cannot describe the media
 * (videos and truncated grids), which makes the worker resolve the post through the API instead.
 * A photo index sends only that image of the post.
 */
export function buildHistorySnapshot(card: HistoryCard, photoIndex: number | null = null): SocialPostSnapshot | undefined {
    if (card.hasVideo || card.hiddenMedia > 0) {
        return undefined;
    }

    const urls = photoIndex === null
        ? card.sendUrls
        : card.sendUrls[photoIndex]
            ? [card.sendUrls[photoIndex]]
            : [];

    if (urls.length === 0) {
        return undefined;
    }

    return {
        text: card.captionText,
        media: urls.map((url) => ({ kind: "photo", url }))
    };
}

/**
 * Poster frames of the videos and GIFs in the post, so the panel shows the artwork being reviewed.
 */
function readVideoPosterUrls(article: Element): string[] {
    for (const node of Array.from(article.querySelectorAll<HTMLImageElement>('[data-testid="tweetPhoto"] img, a[href*="/photo/"] img'))) {
        const url = node.currentSrc || node.src;

        if (url && isXContentVideoPoster(node)) {
            return [url];
        }
    }

    const poster = article.querySelector("video[poster]")?.getAttribute("poster");

    return poster ? [poster] : [];
}
