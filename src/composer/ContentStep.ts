import { applySharedCaption, channelDisplayName, type ComposerModel } from "./ComposerModel";
import { createComposerTextEditor } from "./ComposerTextEditor";
import { pickMediaFiles, mediaDataUrl } from "./MediaPicker";
import { adaptContentForChannel } from "../core/publish/ContentAdapter";
import { getPublishChannel } from "../core/publish/PublishChannels";
import { t } from "../core/i18n/I18n";
import { MaxOutboundMedia } from "../core/types/Publish";

/**
 * Callbacks used by the content step.
 */
export interface ContentStepOptions {
    onChange(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);

    if (className) {
        node.className = className;
    }

    if (text !== undefined) {
        node.textContent = text;
    }

    return node;
}

/**
 * Renders the shared text and media step with the rich text editor.
 *
 * @param model - Composer model.
 * @param options - Change callback.
 * @returns The rendered step.
 */
export function createContentStep(model: ComposerModel, options: ContentStepOptions): HTMLElement {
    const section = el("section", "content-step");
    const card = el("div", "content-card");
    const head = el("div", "content-card__head");
    const title = el("h2", "content-card__title", t("composerSharedContent"));
    const hint = el("span", "content-card__hint", t("composerSharedContentHint"));

    head.append(title, hint);

    const counters = el("div", "content-card__counters");

    const renderCounters = (): void => {
        counters.replaceChildren();

        for (const channelId of model.activeChannels) {
            const channel = getPublishChannel(channelId);
            const adapted = adaptContentForChannel(channel, {
                text: model.sharedText,
                captionHtml: model.sharedCaptionHtml,
                media: []
            });
            const length = adapted.text.length;
            const counter = el("span", "content-counter", `${channelDisplayName(channelId)} ${length} / ${channel.captionLimit}`);

            if (length > channel.captionLimit) {
                counter.dataset.state = "over";
            } else if (length > channel.captionLimit * 0.9) {
                counter.dataset.state = "tight";
            }

            counters.appendChild(counter);
        }
    };

    const editor = createComposerTextEditor({
        initialHtml: model.sharedCaptionHtml,
        placeholder: t("composerTextPlaceholder"),
        minHeight: 170,
        onChange: (html) => {
            applySharedCaption(model, html);
            renderCounters();
            options.onChange();
        }
    });

    const mediaHead = el("div", "content-card__media-head");
    const mediaTitle = el("span", "content-card__title content-card__title--small", t("composerSharedMedia"));
    const mediaCount = el("span", "content-card__hint", `${model.sharedMedia.length} / ${MaxOutboundMedia}`);

    mediaHead.append(mediaTitle, mediaCount);

    const grid = el("div", "content-media");

    const renderMedia = (): void => {
        grid.replaceChildren();

        model.sharedMedia.forEach((item, index) => {
            const thumb = el("div", "content-media__thumb");
            const dataUrl = mediaDataUrl(item);

            if (dataUrl) {
                const image = document.createElement("img");

                image.src = dataUrl;
                image.alt = "";
                thumb.appendChild(image);
            } else {
                thumb.classList.add(`content-media__thumb--${(index % 3) + 1}`);
            }

            const remove = el("button", "content-media__remove", "×");

            remove.type = "button";
            remove.setAttribute("aria-label", t("composerRemoveMedia"));
            remove.addEventListener("click", () => {
                model.sharedMedia.splice(index, 1);
                renderMedia();
                mediaCount.textContent = `${model.sharedMedia.length} / ${MaxOutboundMedia}`;
                options.onChange();
            });
            thumb.appendChild(remove);
            grid.appendChild(thumb);
        });

        if (model.sharedMedia.length < MaxOutboundMedia) {
            const add = el("button", "content-media__add", "+");

            add.type = "button";
            add.title = t("composerAddMedia");
            add.addEventListener("click", () => {
                void pickMediaFiles(true).then((items) => {
                    if (items.length === 0) {
                        return;
                    }

                    model.sharedMedia = [...model.sharedMedia, ...items].slice(0, MaxOutboundMedia);
                    renderMedia();
                    mediaCount.textContent = `${model.sharedMedia.length} / ${MaxOutboundMedia}`;
                    options.onChange();
                });
            });
            grid.appendChild(add);
        }
    };

    renderCounters();
    renderMedia();

    const note = el("p", "content-card__note", t("composerMediaNote"));

    card.append(head, editor.element, counters, mediaHead, grid, note);
    section.appendChild(card);
    return section;
}
