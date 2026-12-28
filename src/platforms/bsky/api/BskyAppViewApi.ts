import type { FetchedSocialPost, SocialMediaItem } from "../../types";
import { parseBskyPostUrl } from "../url/BskyUrl";
import { fetchBskyHlsVideo } from "../content/BskyHlsVideo";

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
 * Converts a Bluesky image URL into the JPEG variant served by Bluesky's CDN.
 * The modern DOM uses extensionless URLs, which the CDN answers with WebP,
 * and Telegram rejects WebP photos (PHOTO_EXT_INVALID). The legacy @jpeg
 * suffix forces a real JPEG payload.
 *
 * @param url Thumbnail or fullsize image URL from the page or the API.
 * @returns The fullsize JPEG URL, or the original URL when it is not a Bluesky image.
 */
export function toBskyFullsizeUrl(url: string): string {
    if (!url.startsWith("https://")) {
        return url;
    }

    const withoutFormat = url.replace(/@[a-z0-9]+$/i, "");
    const fullsize = withoutFormat.replace("/img/feed_thumbnail/", "/img/feed_fullsize/");

    if (!/cdn\.bsky\.app\/img\/feed_(thumbnail|fullsize)\//i.test(fullsize)) {
        return url;
    }

    return `${fullsize}@jpeg`;
}

/**
 * Builds the media list from an AppView post record, excluding video handling.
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

    if (embedType.includes("external") && post.embed?.external?.thumb?.startsWith("https://")) {
        media.push({ kind: "photo", url: post.embed.external.thumb });
    }

    return media;
}

/**
 * Resolves the video media of an AppView post. Direct mp4 playlists are kept as
 * video items; HLS playlists are downloaded and joined through the HLS module,
 * falling back to the thumbnail photo when the download fails.
 */
async function resolvePostVideo(post: AppViewPost): Promise<SocialMediaItem | null> {
    const embedType = post.embed?.$type ?? "";

    if (!embedType.includes("video")) {
        return null;
    }

    const playlist = post.embed?.video?.playlist;

    if (playlist && /^https:\/\//i.test(playlist) && /\.mp4(\?|$)/i.test(playlist)) {
        return { kind: "video", url: playlist };
    }

    const thumbnail = post.embed?.video?.thumbnail ?? null;

    if (!playlist || !/^https:\/\//i.test(playlist)) {
        return thumbnail?.startsWith("https://") ? { kind: "photo", url: thumbnail } : null;
    }

    const inlineVideo = await fetchBskyHlsVideo(playlist);

    if (inlineVideo) {
        return { kind: "video", url: playlist, inlineBlob: inlineVideo };
    }

    return thumbnail?.startsWith("https://") ? { kind: "photo", url: thumbnail } : null;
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

    const media = mediaFromPost(post);
    const video = await resolvePostVideo(post);

    if (video) {
        media.push(video);
    }

    return {
        embedUrl: normalizedUrl,
        sourceUrl: normalizedUrl,
        text: textFromPost(post),
        media
    };
}
