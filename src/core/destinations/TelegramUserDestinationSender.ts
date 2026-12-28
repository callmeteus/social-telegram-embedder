import type { DestinationSender, SendSocialPostOptions } from "./DestinationSender";
import { t } from "../i18n/I18n";
import { fetchBlobWithProgress, formatDownloadProgressMessage } from "../network/FetchProgress";
import type { SendProgressCallback } from "../network/SendProgress";
import { resolveTelegramCaption } from "../telegram/Caption";
import { groupSocialMediaForTelegram } from "../telegram/MediaBatch";
import { getMediaDownloadUrl, guessFileExtension, guessMimeFromFileName, resolveLocalMediaBlob } from "../telegram/TelegramFileUtils";
import { classifyTelegramUserError, describeRawTelegramError, formatTelegramUserError } from "../telegram-user/Errors";
import { telegramHtmlToFormattedText, type FormattedText } from "../telegram-user/FormattedText";
import type { OutgoingMediaFile, TelegramUserMessenger } from "../telegram-user/TelegramUserClient";
import { TelegramUserErrorCode } from "../telegram-user/SessionTypes";
import { TelegramPeerKind, type TelegramPeerDestinationRef } from "../types/DestinationRef";
import { PublishChannelId, PublishOutcomeState, type OutboundPost } from "../types/Publish";
import type { SendResult } from "../types/Results";
import type { SocialMediaItem } from "../../platforms/types";

const DOWNLOAD_FAILED_PREFIX = "Download failed";

/**
 * Sends to a chat of the connected Telegram user account through MTProto.
 * Stories are posted by the account itself.
 */
export class TelegramUserDestinationSender implements DestinationSender {
    /**
     * @param messenger — Connected Telegram user client.
     * @param ref — Target chat of the account.
     */
    public constructor(
        private readonly messenger: TelegramUserMessenger,
        private readonly ref: TelegramPeerDestinationRef
    ) {}

    /**
     * Sends the post to the chat, or posts a story when the channel is a story.
     *
     * @param post — Post to publish.
     * @param options — Options for the operation.
     * @returns Resolves with the result.
     */
    public async sendSocialPost(post: OutboundPost & { embedUrl?: string }, options: SendSocialPostOptions = {}): Promise<SendResult> {
        if (options.channelId === PublishChannelId.TELEGRAM_STORY) {
            return this.sendStory(post, options);
        }

        const captionHtmlResolved = resolveTelegramCaption(options.captionHtml, post.embedUrl ?? "", post.text);
        const caption = telegramHtmlToFormattedText(captionHtmlResolved);
        const mediaTotal = post.media.length;

        try {
            if (mediaTotal === 0) {
                options.onProgress?.({ message: t("progressSendingLink") });
                await this.messenger.sendText(this.ref.peerId, caption, this.ref.topicId);
                return { ok: true };
            }

            if (mediaTotal === 1) {
                const file = await downloadMedia(post.media[0], 1, 1, options.onProgress);

                options.onProgress?.({ message: t("progressSendingToTelegram") });
                await this.messenger.sendMedia(this.ref.peerId, file, caption, (uploaded, total) => {
                    options.onProgress?.(formatUploadProgress(1, 1, uploaded, total));
                }, this.ref.topicId, options.hasSpoiler, options.captionAbove);
                return { ok: true };
            }

            await this.sendBatches(post, caption, options);
            return { ok: true };
        } catch (err) {
            return toFailure(err);
        }
    }

    /**
     * Sends only the post link.
     *
     * @param url — URL.
     * @returns Resolves with the result.
     */
    public async sendLink(url: string): Promise<SendResult> {
        return this.sendPlainText(url);
    }

    /**
     * Sends a test message to the chat.
     *
     * @returns Resolves with the result.
     */
    public async sendTestMessage(): Promise<SendResult> {
        return this.sendPlainText(t("testChannelMessage"));
    }

    private async sendStory(post: OutboundPost & { embedUrl?: string }, options: SendSocialPostOptions): Promise<SendResult> {
        if (post.media.length !== 1) {
            return { ok: false, error: t("composerHintStoryMedia", "1") };
        }

        try {
            const file = await downloadMedia(post.media[0], 1, 1, options.onProgress);
            const captionHtmlResolved = resolveTelegramCaption(options.captionHtml, "", post.text);
            const caption = telegramHtmlToFormattedText(captionHtmlResolved);

            options.onProgress?.({ message: t("composerProgressStory") });
            await this.messenger.sendStory(file, caption, {
                peerId: this.ref.kind === TelegramPeerKind.USER ? undefined : this.ref.peerId,
                privacy: this.ref.kind === TelegramPeerKind.CHANNEL ? undefined : options.privacy,
                stickers: options.storyStickers ?? []
            });
            return { ok: true, state: PublishOutcomeState.PUBLISHED };
        } catch (err) {
            return toFailure(err);
        }
    }

    private async sendBatches(post: OutboundPost & { embedUrl?: string }, caption: FormattedText, options: SendSocialPostOptions): Promise<void> {
        const batches = groupSocialMediaForTelegram(post.media);
        const mediaTotal = post.media.length;
        let mediaIndex = 0;

        for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
            const batch = batches[batchIndex];

            if (batch.length === 1) {
                const file = await downloadMedia(batch[0], mediaIndex + 1, mediaTotal, options.onProgress);

                options.onProgress?.({ message: t("progressSendingToTelegramIndexed", [String(mediaIndex + 1), String(mediaTotal)]) });
                await this.messenger.sendMedia(
                    this.ref.peerId,
                    file,
                    batchIndex === 0 ? caption : undefined,
                    (uploaded, total) => {
                        options.onProgress?.(formatUploadProgress(mediaIndex + 1, mediaTotal, uploaded, total));
                    },
                    this.ref.topicId,
                    options.hasSpoiler,
                    options.captionAbove
                );

                mediaIndex += 1;
                continue;
            }

            const files: OutgoingMediaFile[] = [];

            for (let index = 0; index < batch.length; index++) {
                files.push(await downloadMedia(batch[index], mediaIndex + index + 1, mediaTotal, options.onProgress));
            }

            options.onProgress?.({
                message: t("progressSendingMediaRange", [
                    String(mediaIndex + 1),
                    String(mediaIndex + batch.length),
                    String(mediaTotal)
                ])
            });

            const startIndex = mediaIndex;

            await this.messenger.sendMediaGroup(
                this.ref.peerId,
                files,
                batchIndex === 0 ? caption : undefined,
                (index, uploaded, total) => {
                    options.onProgress?.(formatUploadProgress(startIndex + index + 1, mediaTotal, uploaded, total));
                },
                this.ref.topicId,
                options.hasSpoiler,
                options.captionAbove
            );

            mediaIndex += batch.length;
        }
    }

    private async sendPlainText(text: string): Promise<SendResult> {
        try {
            await this.messenger.sendText(this.ref.peerId, { text, bold: [] }, this.ref.topicId);
            return { ok: true };
        } catch (err) {
            return toFailure(err);
        }
    }
}

async function downloadMedia(
    item: SocialMediaItem,
    itemIndex: number,
    itemTotal: number,
    onProgress?: SendProgressCallback
): Promise<OutgoingMediaFile> {
    const downloadUrl = getMediaDownloadUrl(item);
    const blob = resolveLocalMediaBlob(item) ?? await fetchBlobWithProgress(downloadUrl, (loaded, total) => {
        onProgress?.(formatDownloadProgressMessage(itemIndex, itemTotal, loaded, total));
    });
    const fileName = `social-media-${itemIndex}.${guessFileExtension(downloadUrl, blob.type)}`;

    return {
        kind: item.kind,
        // Some CDNs (Bluesky) serve media without a content type; the upload needs a real MIME.
        blob: blob.type ? blob : new Blob([blob], { type: guessMimeFromFileName(fileName) ?? blob.type }),
        fileName
    };
}

function formatUploadProgress(itemIndex: number, itemTotal: number, uploaded: number, total: number) {
    const percent = total > 0 ? Math.min(100, Math.round((uploaded / total) * 100)) : undefined;
    const message = itemTotal > 1
        ? t("progressSendingToTelegramIndexed", [String(itemIndex), String(itemTotal)])
        : t("progressSendingToTelegram");

    return { message, percent };
}

function toFailure(err: unknown): SendResult {
    if (err instanceof Error && err.message.startsWith(DOWNLOAD_FAILED_PREFIX)) {
        return { ok: false, error: t("errorMediaDownloadFailed") };
    }

    const error = classifyTelegramUserError(err);

    console.error("[telegram-user] send failed (%s): %O", error.code, err);

    const message = formatTelegramUserError(error);

    return {
        ok: false,
        // Unclassified errors keep their raw text so the real cause is reportable.
        error: error.code === TelegramUserErrorCode.UNKNOWN
            ? `${message} (${describeRawTelegramError(err) || "no detail"})`
            : message,
        floodWaitSeconds: error.code === TelegramUserErrorCode.FLOOD_WAIT ? error.waitSeconds ?? 1 : undefined
    };
}
