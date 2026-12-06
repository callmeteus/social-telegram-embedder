import { getPublishChannel } from "../../core/publish/PublishChannels";
import { storyStickerText } from "../../core/publish/StoryStickers";
import { PublishChannelId, PublishKind, type StorySticker } from "../../core/types/Publish";
import { t } from "../../core/i18n/I18n";
import type { SocialMediaItem } from "../../platforms/types";

/**
 * Identity shown in the preview header.
 */
export interface PreviewProfile {
    name: string;
    photoUrl?: string | null;
}

function mediaThumb(item: SocialMediaItem, index: number): HTMLElement {
    if (item.inlineBlob) {
        const image = document.createElement("img");

        image.src = `data:${item.inlineBlob.mimeType};base64,${item.inlineBlob.base64}`;
        image.alt = "";
        image.className = "preview-thumb";
        return image;
    }

    const placeholder = document.createElement("span");

    placeholder.className = `preview-thumb preview-thumb--${(index % 3) + 1}`;
    return placeholder;
}

function buildStickerChips(stickers: StorySticker[], className: string): DocumentFragment {
    const fragment = document.createDocumentFragment();

    for (const sticker of stickers) {
        const chip = document.createElement("span");

        chip.className = className;
        chip.textContent = storyStickerText(sticker);
        chip.style.left = `${sticker.placement.x * 100}%`;
        chip.style.top = `${sticker.placement.y * 100}%`;
        fragment.appendChild(chip);
    }

    return fragment;
}

/**
 * Renders the story preview of one channel.
 */
function renderStoryPreview(
    channelId: PublishChannelId,
    text: string,
    media: SocialMediaItem[],
    stickers: StorySticker[],
    profile: PreviewProfile
): HTMLElement {
    const stage = document.createElement("div");

    stage.className = "story-preview";

    if (channelId === PublishChannelId.INSTAGRAM_STORY) {
        stage.classList.add("story-preview--ig");
    } else if (channelId === PublishChannelId.FACEBOOK_STORY) {
        stage.classList.add("story-preview--fb");
    } else {
        stage.classList.add("story-preview--tg");
    }

    const progress = document.createElement("div");

    progress.className = "story-preview__progress";
    progress.append(document.createElement("span"), document.createElement("span"), document.createElement("span"));

    const header = document.createElement("div");
    const avatar = document.createElement("span");
    const name = document.createElement("span");

    header.className = "story-preview__head";
    avatar.className = "story-preview__avatar";

    if (profile.photoUrl) {
        const image = document.createElement("img");

        image.className = "story-preview__avatar-image";
        image.src = profile.photoUrl;
        image.alt = "";
        avatar.textContent = "";
        avatar.appendChild(image);
    } else {
        avatar.textContent = profile.name.trim().charAt(0).toUpperCase() || "?";
    }

    name.className = "story-preview__name";
    name.textContent = profile.name;
    header.append(avatar, name);

    const caption = document.createElement("p");

    caption.className = "story-preview__caption";
    caption.textContent = text;

    const mediaLayer = document.createElement("div");
    const stickersLayer = document.createElement("div");

    stickersLayer.className = "story-preview__stickers";
    stickersLayer.appendChild(buildStickerChips(stickers, "story-preview__sticker"));

    if (media[0]) {
        const thumb = mediaThumb(media[0], 0);

        thumb.classList.add("story-preview__media");
        mediaLayer.appendChild(thumb);
    }

    stage.append(progress, mediaLayer, header, caption, stickersLayer);
    return stage;
}

/**
 * Renders the feed preview of one channel.
 */
function renderFeedPreview(
    channelId: PublishChannelId,
    text: string,
    media: SocialMediaItem[],
    profile: PreviewProfile
): HTMLElement {
    const card = document.createElement("div");

    card.className = "feed-preview";

    if (channelId === PublishChannelId.X_FEED) {
        card.classList.add("feed-preview--x");
    } else if (channelId === PublishChannelId.FACEBOOK_FEED) {
        card.classList.add("feed-preview--fb");
    } else if (channelId === PublishChannelId.INSTAGRAM_FEED) {
        card.classList.add("feed-preview--ig");
    } else {
        card.classList.add("feed-preview--tg");
    }

    const header = document.createElement("div");
    const avatar = document.createElement("span");
    const meta = document.createElement("div");
    const name = document.createElement("strong");
    const handle = document.createElement("span");

    header.className = "feed-preview__head";
    avatar.className = "feed-preview__avatar";

    if (profile.photoUrl) {
        const image = document.createElement("img");

        image.className = "feed-preview__avatar-image";
        image.src = profile.photoUrl;
        image.alt = "";
        avatar.textContent = "";
        avatar.appendChild(image);
    } else {
        avatar.textContent = profile.name.trim().charAt(0).toUpperCase() || "?";
    }

    name.textContent = profile.name;
    handle.textContent = `@${profile.name.toLowerCase().replace(/[^a-z0-9_]+/g, "") || "profile"}`;
    meta.className = "feed-preview__meta";
    meta.append(name, handle);
    header.append(avatar, meta);

    const body = document.createElement("p");

    body.className = "feed-preview__text";
    body.textContent = text;

    const grid = document.createElement("div");

    grid.className = "feed-preview__media";

    for (let index = 0; index < Math.min(media.length, 4); index++) {
        grid.appendChild(mediaThumb(media[index], index));
    }

    card.append(header, body, grid);
    return card;
}

/**
 * Renders the preview of a channel, using the channel kind to pick the layout.
 *
 * @param channelId - Channel identifier.
 * @param text - Text to process.
 * @param media - Media items.
 * @param stickers - Story stickers.
 * @param profile - Identity shown in the preview header.
 * @returns The result.
 */
export function renderPreview(
    channelId: PublishChannelId,
    text: string,
    media: SocialMediaItem[],
    stickers: StorySticker[],
    profile?: PreviewProfile
): HTMLElement {
    const channel = getPublishChannel(channelId);
    const resolvedProfile = profile ?? { name: t(channel.labelKey) };

    if (channel.kind === PublishKind.STORY) {
        return renderStoryPreview(channelId, text, media, stickers, resolvedProfile);
    }

    return renderFeedPreview(channelId, text, media, resolvedProfile);
}
