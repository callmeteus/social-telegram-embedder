import type { DestinationSender, SendSocialPostOptions } from "./DestinationSender";
import type { TelegramClient } from "../telegram/TelegramClient";
import type { SendResult } from "../types/Results";
import type { OutboundPost } from "../types/Publish";

/**
 * Sends to a single Telegram chat through the Bot API.
 */
export class TelegramDestinationSender implements DestinationSender {
    /**
     * @param client - Client authenticated with the Telegram bot token.
     * @param chatId - Target chat or channel id.
     */
    public constructor(
        private readonly client: TelegramClient,
        private readonly chatId: string
    ) {}

    /**
     * Sends the post to the configured chat through the Bot API.
     *
     * @param post - Post to publish.
     * @param options - Options for the operation.
     * @returns Resolves with the result.
     */
    public sendSocialPost(post: OutboundPost, options: SendSocialPostOptions = {}): Promise<SendResult> {
        return this.client.sendSocialPost(
            this.chatId,
            post,
            options.onProgress,
            options.captionHtml,
            options.hasSpoiler,
            options.captionAbove
        );
    }

    /**
     * Sends only the post link.
     *
     * @param url - URL.
     * @returns Resolves with the result.
     */
    public sendLink(url: string): Promise<SendResult> {
        return this.client.sendMessage(this.chatId, url);
    }

    /**
     * Sends a test message to the configured chat.
     *
     * @returns Resolves with the result.
     */
    public sendTestMessage(): Promise<SendResult> {
        return this.client.sendTestMessage(this.chatId);
    }
}
