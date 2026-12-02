import type { DestinationSender, SendSocialPostOptions } from "../../core/destinations/DestinationSender";
import type { SocialProfileConnection } from "../../core/types/Config";
import { PublishChannelId, PublishKind, type OutboundPost } from "../../core/types/Publish";
import type { SendResult } from "../../core/types/Results";
import { publishToSite } from "./SitePublishBridge";

/**
 * Pre-fills the composer of a social profile through the browser session.
 * It never publishes: the user confirms on the site.
 */
export class SocialSiteDestinationSender implements DestinationSender {
    /**
     * Creates a sender for one social profile.
     *
     * @param profile - Social profile.
     */
    public constructor(private readonly profile: SocialProfileConnection) {}

    /**
     * Pre-fills the site composer with the post, media, audience and stickers.
     *
     * @param post - Post to publish.
     * @param options - Options for the operation.
     * @returns Resolves with the result.
     */
    public sendSocialPost(post: OutboundPost, options: SendSocialPostOptions = {}): Promise<SendResult> {
        return publishToSite({
            profile: this.profile,
            kind: this.kindFor(options.channelId),
            text: post.text,
            media: post.media,
            privacy: options.privacy,
            stickers: options.storyStickers
        });
    }

    /**
     * Pre-fills the site composer with a link only.
     *
     * @param url - URL.
     * @returns Resolves with the result.
     */
    public sendLink(url: string): Promise<SendResult> {
        return publishToSite({
            profile: this.profile,
            kind: PublishKind.FEED,
            text: url,
            media: []
        });
    }

    /**
     * Social profiles cannot send a test message.
     *
     * @returns Resolves with the result.
     */
    public sendTestMessage(): Promise<SendResult> {
        return Promise.resolve({
            ok: false,
            error: "siteTestUnsupported"
        });
    }

    private kindFor(channelId: SendSocialPostOptions["channelId"]): PublishKind {
        return channelId === PublishChannelId.FACEBOOK_STORY || channelId === PublishChannelId.INSTAGRAM_STORY
            ? PublishKind.STORY
            : PublishKind.FEED;
    }
}
