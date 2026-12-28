import type { FetchedSocialPost, SocialMediaItem } from "../../types";
import { parseBskyPostUrl } from "../url/BskyUrl";

/** Public Bluesky AppView that serves read-only post data without authentication. */
const APPVIEW_ENDPOINT = "https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts";

/** Shape of an embedded image view as served by the AppView. */
interface AppViewImage {
    fullsize?: string;
    thumb?: string;
}

/** Shape of an embedded video view as served by the AppView. */
interface AppViewVideo {
    playlist?: string;
    thumbnail?: string;
}

/** Shape of an embedded external link card as served by the AppView. */
interface AppViewExternal {
    uri?: string;
    title?: string;
    description?: string;
    thumb?: string;
}

/** Subset of an AppView post record this adapter consumes. */
interface AppViewPost {
    author?: {
        displayName?: string;
        handle?: string;
    };
    record?: {
        text?: string;
    };
    embed?: {
        $type?: string;
        images?: AppViewImage[];
        video?: AppViewVideo;
        external?: AppViewExternal;
    };
    quote?: {
        author?: {
            displayName?: string;
        };
        record?: {
            text?: string;
        };
    };
}

/**
 * Converts a feed_thumbnail URL into the highest quality variant served by Bluesky's CDN.
 *
 * @param url Thumbnail image URL from the page or the API.
 * @returns The fullsize image URL, or the original URL when it is not a thumbnail.
 */
export function toBskyFullsizeUrl(url: string): string {
    return url.replace("/img/feed_thumbnail/", "/img/feed_fullsize/");
}

/**
 * Resolves whether a video is playable: only direct progressive files can be sent to Telegram.
 * Bluesky serves videos as HLS playlists, which Telegram cannot ingest.
 */
function playableVideoUrl(video: AppViewVideo | undefined): string | null {
    if (!video?.playlist || !video.playlist.startsWith("https://")) {
        return null;
    }

    return /\.mp4(\?|$)/i.test(video.playlist) ? video.playlist : null;
}

/**
 * Builds the media list from an AppView post record.
 */
function mediaFromPost(post: AppViewPost): SocialMediaItem[] {
    const media: SocialMediaItem[] = [];
    const embedType = post.embed?.$type ?? "";

    if (embedType.includes("images")) {
        for (const image of post.embed?.images ?? []) {
            const url = image.fullsize ?? image.thumb;

            if (url?.startsWith("https://")) {
                media.push({ kind: "photo", url: toBskyFullsizeUrl(url) });
            }
        }
    }

    if (embedType.includes("video")) {
        const playable = playableVideoUrl(post.embed?.video);
        const thumbnail = post.embed?.video?.thumbnail;

        // HLS playlists cannot be sent to Telegram, so video posts fall back to their
        // thumbnail image when one is available; the post link stays in the caption.
        if (playable) {
            media.push({ kind: "video", url: playable });
        } else if (thumbnail?.startsWith("https://")) {
            media.push({ kind: "photo", url: thumbnail });
        }
    }

    if (embedType.includes("external") && post.embed?.external?.thumb?.startsWith("https://")) {
        media.push({ kind: "photo", url: post.embed.external.thumb });
    }

    return media;
}

/**
 * Builds the caption text for an AppView post, including author attribution and quote text.
 */
function textFromPost(post: AppViewPost): string {
    const author = post.author?.displayName?.trim() || post.author?.handle?.trim() || "";
    const body = (post.record?.text ?? "").trim();
    const quoteAuthor = post.quote?.author?.displayName?.trim();
    const quoteBody = (post.quote?.record?.text ?? "").trim();
    const quoteSection = quoteAuthor && quoteBody
        ? `${quoteAuthor}:\n${quoteBody}`
        : quoteBody;

    const parts = [author, body, quoteSection].filter((part) => part.length > 0);

    return parts.join("\n\n");
}

/**
 * Fetches a Bluesky post from the public AppView and converts it to the shared post shape.
 *
 * @param normalizedUrl Canonical bsky.app post URL.
 * @returns The fetched post, or null when the AppView cannot serve it.
 */
export async function fetchBskyPost(normalizedUrl: string): Promise<FetchedSocialPost | null> {
    const identity = parseBskyPostUrl(normalizedUrl);

    if (!identity) {
        return null;
    }

    const uri = `at://${identity.handle}/app.bsky.feed.post/${identity.postId}`;
    let payload: { posts?: AppViewPost[] };

    try {
        const response = await fetch(`${APPVIEW_ENDPOINT}?uris=${encodeURIComponent(uri)}`, {
            headers: {
                Accept: "application/json"
            }
        });

        if (!response.ok) {
            return null;
        }

        payload = await response.json() as { posts?: AppViewPost[] };
    } catch (err) {
        console.debug("[bsky] AppView fetch failed for %s: %O", normalizedUrl, err);
        return null;
    }

    const post = payload.posts?.[0];

    if (!post) {
        return null;
    }

    return {
        embedUrl: normalizedUrl,
        sourceUrl: normalizedUrl,
        text: textFromPost(post),
        media: mediaFromPost(post)
    };
}
