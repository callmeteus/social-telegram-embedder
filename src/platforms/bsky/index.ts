import { bskyPlatformManifest } from "./manifest";
import { fetchBskyPost } from "./api/BskyAppViewApi";
import { injectBskyContent } from "./content/InjectButton";
import { normalizeBskyPostUrl } from "./url/BskyUrl";
import type { FetchedSocialPost, SocialPlatform } from "../types";
import { SocialPlatformId } from "../types";
import type { DestinationSender } from "../../core/destinations";
import type { SendProgressCallback } from "../../core/network/SendProgress";
import type { SendResult } from "../../core/types/Results";

/**
 * Bluesky platform adapter.
 *
 * @returns Resolves with the value, or null when unavailable.
 */
export const bskyPlatform: SocialPlatform = {
    id: SocialPlatformId.BSKY,
    label: "Bluesky",
    manifest: bskyPlatformManifest,
    injectContent: injectBskyContent,
    normalizePostUrl: normalizeBskyPostUrl,
    async fetchPost(normalizedUrl): Promise<FetchedSocialPost | null> {
        return fetchBskyPost(normalizedUrl);
    },
    sendPost(
        sender: DestinationSender,
        post: FetchedSocialPost,
        onProgress?: SendProgressCallback,
        captionHtml?: string,
        hasSpoiler?: boolean,
        captionAbove?: boolean
    ): Promise<SendResult> {
        return sender.sendSocialPost(post, { onProgress, captionHtml, hasSpoiler, captionAbove });
    },
    progressMessages: {
        fetching: "progressFetchingPost",
        invalidUrl: "errorInvalidPostUrl"
    }
};
