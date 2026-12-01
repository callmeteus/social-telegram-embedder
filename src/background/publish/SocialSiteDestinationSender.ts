import type { DestinationSender, SendSocialPostOptions } from "../../core/destinations/DestinationSender";
import type { SocialProfileConnection } from "../../core/types/Config";
import { PublishChannelId, PublishKind, type OutboundPost } from "../../core/types/Publish";
import { SocialNetworkId } from "../../core/types/SocialNetwork";
import type { SendResult } from "../../core/types/Results";
import { publishToSite } from "./SitePublishBridge";

/**
 * Pre-fills the composer of a social profile through the browser session.
 * It never publishes: the user confirms on the site.
 */
export class SocialSiteDestinationSender implements DestinationSender {
    public constructor(private readonly profile: SocialProfileConnection) {}

    public sendSocialPost(post: OutboundPost, options: SendSocialPostOptions = {}): Promise<SendResult> {
        return publishToSite({
            profile: this.profile,
            kind: options.channelId === PublishChannelId.TELEGRAM_STORY ? PublishKind.STORY : this.kindFor(options.channelId),
            text: post.text,
            media: post.media,
            privacy: options.privacy,
            stickers: options.storyStickers
        });
    }

    public sendLink(url: string): Promise<SendResult> {
        return publishToSite({
            profile: this.profile,
            kind: PublishKind.FEED,
            text: url,
            media: []
        });
    }

    public sendTestMessage(): Promise<SendResult> {
        return Promise.resolve({
            ok: false,
            error: "siteTestUnsupported"
        });
    }

    private kindFor(channelId: SendSocialPostOptions["channelId"]): PublishKind {
        if (channelId === PublishChannelId.FACEBOOK_STORY
            || channelId === PublishChannelId.INSTAGRAM_STORY
            || channelId === PublishChannelId.TELEGRAM_STORY) {
            return PublishKind.STORY;
        }

        return this.profile.network === SocialNetworkId.TELEGRAM ? PublishKind.STORY : PublishKind.FEED;
    }
}
