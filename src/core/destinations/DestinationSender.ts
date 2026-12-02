import type { SendProgressCallback } from "../network/SendProgress";
import type { SendResult } from "../types/Results";
import type { OutboundPost } from "../types/Publish";
import type { PublishChannelId, PublishPrivacy, StorySticker } from "../types/Publish";

/**
 * Optional behaviour requested for one send.
 */
export interface SendSocialPostOptions {
    onProgress?: SendProgressCallback;
    /**
     * Telegram HTML when the sender is a Telegram chat.
     */
    captionHtml?: string;
    hasSpoiler?: boolean;
    captionAbove?: boolean;
    /**
     * Channel being published, used to tell feed from story.
     */
    channelId?: PublishChannelId;
    /**
     * Audience chosen in the composer.
     */
    privacy?: PublishPrivacy;
    /**
     * Stickers to place on a story.
     */
    storyStickers?: StorySticker[];
}

/**
 * Sends content to one configured destination channel. One implementation per provider.
 */
export interface DestinationSender {
    /**
     * Sends a post with its media and caption.
     */
    sendSocialPost(post: OutboundPost, options?: SendSocialPostOptions): Promise<SendResult>;
    /**
     * Sends only the post link, used when post details could not be fetched.
     */
    sendLink(url: string): Promise<SendResult>;
    /**
     * Sends a test message to confirm the channel is reachable.
     */
    sendTestMessage(): Promise<SendResult>;
}
