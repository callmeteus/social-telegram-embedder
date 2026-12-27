import { xPlatformManifest } from "./manifest";
import { injectXContent } from "./content/InjectButton";
import { fetchTweetByFixupxUrl } from "./api/FixupxApi";
import { toFixupxTweetUrl } from "./url/FixupxUrl";
import type { SocialPlatform } from "../types";
import { SocialPlatformId } from "../types";
import type { FetchedSocialPost } from "../types";

/**
 * Maps FxTwitter payload to the cross-platform post shape.
 */
function mapFetchedTweet(tweet: NonNullable<Awaited<ReturnType<typeof fetchTweetByFixupxUrl>>>): FetchedSocialPost {
    return {
        embedUrl: tweet.fixupxUrl,
        sourceUrl: tweet.originalUrl,
        text: tweet.text,
        media: tweet.media
    };
}

/**
 * X/Twitter platform adapter.
 */
export const xPlatform: SocialPlatform = {
    id: SocialPlatformId.X,
    label: "X",
    manifest: xPlatformManifest,
    injectContent: injectXContent,
    normalizePostUrl: toFixupxTweetUrl,
    async fetchPost(normalizedUrl, context) {
        const tweet = await fetchTweetByFixupxUrl(normalizedUrl, {
            csrfToken: context?.xCsrfToken,
            protectedHint: context?.xProtectedHint,
            onWarning: context?.onWarning
        });

        if (!tweet) {
            return null;
        }

        return mapFetchedTweet(tweet);
    },
    sendPost(sender, post, onProgress, captionHtml, hasSpoiler, captionAbove) {
        return sender.sendSocialPost(post, { onProgress, captionHtml, hasSpoiler, captionAbove });
    },
    progressMessages: {
        fetching: "progressFetchingPost",
        invalidUrl: "errorInvalidPostUrl"
    }
};
