import { chatIcon, networkIcon, stickerIcon } from "./ChannelIcons";
import {
    addSticker,
    channelHints,
    channelMedia,
    channelPrivacyOptions,
    channelStickerTypes,
    destinationKindOf,
    type ChannelDraft,
    type ComposerModel
} from "./ComposerModel";
import { createStickerEditor } from "./StickerEditor";
import { createComposerTextEditor } from "./ComposerTextEditor";
import { pickMediaFiles, mediaDataUrl } from "./MediaPicker";
import { renderPreview } from "./previews/PreviewRegistry";
import { adaptContentForChannel } from "../core/publish/ContentAdapter";
import { toPlainText, toTelegramCaptionHtml } from "../core/publish/CaptionFormat";
import { getPublishChannel } from "../core/publish/PublishChannels";
import { normalizePrivacy, privacyLabelKey } from "../core/publish/PrivacyOptions";
import { t } from "../core/i18n/I18n";
import { sendRuntimeMessage } from "../core/extension/ExtensionContext";
import { RuntimeMessageType, type ChannelPhotoResponse } from "../core/types/Messages";
import { DestinationRefType, getDestinationRefKey, TelegramPeerKind } from "../core/types/DestinationRef";
import { PublishChannelId, PublishKind } from "../core/types/Publish";
import { SocialNetworkId } from "../core/types/SocialNetwork";
import type { SocialMediaItem } from "../platforms/types";

/**
 * Callbacks used by the channels step.
 */
export interface ChannelsStepOptions {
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

const ChangeLabels: Record<string, string> = {
    "markdown-kept": "composerChangeMarkdownKept",
    "markdown-removed": "composerChangeMarkdownRemoved",
    "link-kept": "composerChangeLinkKept",
    "link-moved-to-comment": "composerChangeLinkMoved",
    "link-removed": "composerChangeLinkRemoved",
    truncated: "composerChangeTruncated",
    "hashtags-capped": "composerChangeHashtagsCapped",
    "hashtags-removed": "composerChangeHashtagsRemoved"
};

/**
 * Renders the channel tabs, editors, hints and previews.
 */
export class ChannelsStep {
    public readonly element: HTMLElement;
    private readonly hidden = new Set<PublishChannelId>();
    private activeTab: PublishChannelId | null;
    private pickerOpen = false;
    private query = "";
    private kindFilter = "all";

    /**
     * Creates the channels step for a composer model.
     *
     * @param model - Composer model.
     * @param options - Options for the operation.
     */
    public constructor(
        private readonly model: ComposerModel,
        private readonly options: ChannelsStepOptions
    ) {
        this.element = el("section", "channels-card");
        this.activeTab = model.activeChannels[0] ?? null;
        this.render();
    }

    /**
     * Channels the user kept in the draft.
     */
    public get visibleChannels(): PublishChannelId[] {
        return this.model.activeChannels.filter((channelId) => !this.hidden.has(channelId));
    }

    /**
     * Channels hidden by the user.
     */
    public get hiddenChannels(): PublishChannelId[] {
        return Array.from(this.hidden);
    }

    /**
     * Shows or hides a channel tab.
     *
     * @param channelId - Channel identifier.
     * @param visible - Visible.
     */
    public toggleChannel(channelId: PublishChannelId, visible: boolean): void {
        if (visible) {
            this.hidden.delete(channelId);
            this.activeTab = channelId;
        } else {
            this.hidden.add(channelId);

            if (this.activeTab === channelId) {
                this.activeTab = this.visibleChannels[0] ?? null;
            }
        }

        this.render();
        this.options.onChange();
    }

    /**
     * Re-renders the whole step.
     */
    public render(): void {
        this.element.replaceChildren(this.renderTabs(), this.renderPanel());
    }

    private renderTabs(): HTMLElement {
        const bar = el("div", "channels-tabs");
        const visible = this.visibleChannels;

        for (const channelId of visible) {
            const channel = getPublishChannel(channelId);
            const draft = this.model.drafts[channelId];
            const tab = el("button", "channels-tab");

            tab.type = "button";
            tab.dataset.active = String(channelId === this.activeTab);
            tab.append(
                networkIcon(channel.network, 15),
                document.createTextNode(t(channel.labelKey))
            );

            if (channel.kind === PublishKind.STORY) {
                tab.appendChild(el("span", "channels-tab__story", "Story"));
            }

            tab.appendChild(el("span", "channels-tab__count", String(draft.selected.length)));
            tab.addEventListener("click", () => {
                this.activeTab = channelId;
                this.render();
            });

            const close = el("span", "channels-tab__close", "×");

            close.setAttribute("role", "button");
            close.setAttribute("aria-label", t("composerRemoveChannel"));
            close.addEventListener("click", (event) => {
                event.stopPropagation();
                this.toggleChannel(channelId, false);
            });
            tab.appendChild(close);
            bar.appendChild(tab);
        }

        const add = el("button", "channels-tab channels-tab--add", "+");

        add.type = "button";
        add.title = t("composerAddChannel");
        add.addEventListener("click", () => this.openAddMenu(bar));
        bar.appendChild(add);

        return bar;
    }

    private openAddMenu(anchor: HTMLElement): void {
        const menu = el("div", "channels-add-menu");
        const hidden = this.model.activeChannels.filter((channelId) => this.hidden.has(channelId));

        if (hidden.length === 0) {
            menu.textContent = t("composerNoHiddenChannels");
        }

        for (const channelId of hidden) {
            const channel = getPublishChannel(channelId);
            const row = el("button", "channels-add-menu__row");

            row.type = "button";
            row.append(networkIcon(channel.network, 14), document.createTextNode(t(channel.labelKey)));

            if (channel.kind === PublishKind.STORY) {
                row.appendChild(el("span", "channels-tab__story", "Story"));
            }

            row.addEventListener("click", () => {
                menu.remove();
                this.toggleChannel(channelId, true);
            });
            menu.appendChild(row);
        }

        anchor.appendChild(menu);

        setTimeout(() => {
            document.addEventListener("click", () => menu.remove(), { once: true });
        }, 0);
    }

    private renderPanel(): HTMLElement {
        const panel = el("div", "channels-panel");
        const channelId = this.activeTab;

        if (!channelId) {
            panel.appendChild(el("p", "channels-empty", t("composerNoChannels")));
            return panel;
        }

        const draft = this.model.drafts[channelId];
        const channel = getPublishChannel(channelId);
        const media = channelMedia(this.model, channelId);

        panel.append(
            this.renderDestinations(channelId, draft),
            this.renderEditor(channelId, draft),
            ...(draft.comment ? [this.renderPendingComment(draft)] : []),
            this.renderPrivacy(channelId, draft),
            ...(channel.kind === PublishKind.STORY ? [this.renderStickers(channelId, draft)] : []),
            this.renderMedia(channelId, draft, media, channel.kind === PublishKind.STORY),
            this.renderHints(channelId),
            this.renderPreview(channelId, draft, media)
        );

        return panel;
    }

    private renderDestinations(channelId: PublishChannelId, draft: ChannelDraft): HTMLElement {
        const area = el("div", "channels-subhead dest-area");
        const destinations = this.model.destinations[channelId];
        const selectedKeys = new Set(draft.selected);
        const selected = el("div", "dest-selected");

        for (const destination of destinations.filter((entry) => selectedKeys.has(getDestinationRefKey(entry.ref)))) {
            const chip = el("span", "dest-chip dest-chip--selected");

            chip.dataset.on = "true";
            chip.append(
                destination.kind === "profile"
                    ? networkIcon(getPublishChannel(channelId).network, 13)
                    : chatIcon(destination.kind, 13),
                document.createTextNode(destination.title)
            );

            if (destination.kind !== "profile") {
                chip.appendChild(el("span", "dest-chip__kind", chatKindLabel(destination.kind)));
            }

            const close = el("span", "dest-chip__close", "×");

            close.setAttribute("role", "button");
            close.setAttribute("aria-label", t("composerRemoveDestination"));
            close.addEventListener("click", () => {
                draft.selected = draft.selected.filter((entry) => entry !== getDestinationRefKey(destination.ref));
                this.render();
                this.options.onChange();
            });
            chip.appendChild(close);
            selected.appendChild(chip);
        }

        if (selected.childElementCount === 0) {
            selected.appendChild(el("span", "dest-empty", t("composerNoDestinations")));
        }

        const toggle = el("button", "dest-picker__toggle", t("composerChooseDestinations", String(draft.selected.length)));

        toggle.type = "button";
        toggle.dataset.open = String(this.pickerOpen);
        toggle.addEventListener("click", () => {
            this.pickerOpen = !this.pickerOpen;
            this.render();
        });

        area.append(selected, toggle);

        if (!this.pickerOpen) {
            return area;
        }

        const panel = el("div", "dest-picker__panel");
        const search = el("input", "dest-search");
        const filter = el("select", "dest-filter");
        const list = el("div", "dest-list");
        const filterOptions: Array<[string, string]> = [
            ["all", t("composerFilterAll")],
            ["CHANNEL", t("composerFilterChannel")],
            ["GROUP", t("composerFilterGroup")],
            ["USER", t("composerFilterPrivate")],
            ["BOT", t("composerFilterBot")]
        ];

        search.type = "search";
        search.placeholder = t("composerSearchDestinations");
        search.value = this.query;

        for (const [value, label] of filterOptions) {
            const option = document.createElement("option");

            option.value = value;
            option.textContent = label;
            option.selected = this.kindFilter === value;
            filter.appendChild(option);
        }

        const rebuild = (): void => {
            const query = this.query.trim().toLowerCase();
            const rows = destinations.filter((destination) => {
                const matchesQuery = !query || destination.title.toLowerCase().includes(query);
                const matchesKind = this.kindFilter === "all"
                    || destination.kind === this.kindFilter
                    || (this.kindFilter === "USER" && destination.kind === "profile");

                return matchesQuery && matchesKind;
            }).slice(0, 150);

            list.replaceChildren();

            for (const destination of rows) {
                const key = getDestinationRefKey(destination.ref);
                const row = el("button", "dest-row");

                row.type = "button";
                row.dataset.on = String(selectedKeys.has(key));
                row.append(
                    destination.kind === "profile"
                        ? networkIcon(getPublishChannel(channelId).network, 14)
                        : chatIcon(destination.kind, 14),
                    el("span", "dest-row__title", destination.title),
                    el("span", "dest-row__kind", destination.kind === "profile" ? t("composerChatProfile") : chatKindLabel(destination.kind)),
                    el("span", "dest-row__check", "✓")
                );
                row.addEventListener("click", () => {
                    if (selectedKeys.has(key)) {
                        draft.selected = draft.selected.filter((entry) => entry !== key);
                        selectedKeys.delete(key);
                    } else {
                        draft.selected = [...draft.selected, key];
                        selectedKeys.add(key);
                    }

                    this.render();
                    this.options.onChange();
                });
                list.appendChild(row);
            }

            if (rows.length === 0) {
                list.appendChild(el("p", "dest-empty", t("composerNoResults")));
            }
        };

        search.addEventListener("input", () => {
            this.query = search.value;
            rebuild();
        });
        filter.addEventListener("change", () => {
            this.kindFilter = filter.value;
            rebuild();
        });
        panel.append(search, filter, list);
        area.appendChild(panel);
        rebuild();
        return area;
    }

    private renderEditor(channelId: PublishChannelId, draft: ChannelDraft): HTMLElement {
        const wrap = el("div", "channels-editor");
        const head = el("div", "channels-editor__head");
        const title = el("span", "channels-editor__title", t("composerTextFor", t(getPublishChannel(channelId).labelKey)));
        const badge = el("span", "channels-editor__badge", draft.edited ? t("composerCustomText") : t("composerAdaptedText"));
        const restore = el("button", "channels-editor__restore", t("composerRestoreText"));

        head.append(title, badge, restore);
        restore.type = "button";
        restore.hidden = !draft.edited;
        restore.addEventListener("click", () => {
            const adapted = adaptContentForChannel(getPublishChannel(channelId), {
                text: this.model.sharedText,
                captionHtml: this.model.sharedCaptionHtml,
                media: []
            });

            draft.edited = false;
            draft.text = adapted.text;
            draft.captionHtml = adapted.captionHtml ?? toTelegramCaptionHtml(adapted.text);
            draft.comment = adapted.comment;
            this.render();
            this.options.onChange();
        });

        const editor = createComposerTextEditor({
            initialHtml: draft.captionHtml,
            placeholder: t("composerTextPlaceholder"),
            minHeight: 130,
            onChange: (html) => {
                draft.captionHtml = html;
                draft.text = toPlainText(html);
                draft.edited = true;
                badge.textContent = t("composerCustomText");
                restore.hidden = false;
                this.options.onChange();
            }
        });

        wrap.append(head, editor.element, this.renderChanges(channelId, draft));
        return wrap;
    }

    private renderPendingComment(draft: ChannelDraft): HTMLElement {
        const box = el("div", "channels-comment");
        const label = el("span", "channels-field__label", t("composerLinkForComment"));
        const value = el("code", "channels-comment__url", draft.comment ?? "");
        const copy = el("button", "channels-comment__copy", t("composerCopy"));

        copy.type = "button";
        copy.addEventListener("click", () => {
            void navigator.clipboard?.writeText(draft.comment ?? "");
            copy.textContent = t("composerCopied");
        });
        box.append(label, value, copy);
        return box;
    }

    private renderChanges(channelId: PublishChannelId, draft: ChannelDraft): HTMLElement {
        const row = el("div", "channels-changes");

        if (draft.edited) {
            row.appendChild(el("span", "change-chip change-chip--custom", t("composerCustomText")));
            return row;
        }

        const channel = getPublishChannel(channelId);
        const adapted = adaptContentForChannel(channel, {
            text: this.model.sharedText,
            captionHtml: this.model.sharedCaptionHtml,
            media: []
        });

        for (const change of adapted.changes) {
            const label = t(ChangeLabels[change.id] ?? change.id);
            const chip = el("span", `change-chip change-chip--${change.id.includes("removed") || change.id === "link-moved-to-comment" ? "drop" : "keep"}`, label);

            row.appendChild(chip);
        }

        return row;
    }

    private renderPrivacy(channelId: PublishChannelId, draft: ChannelDraft): HTMLElement {
        const kind = destinationKindOf(this.model, channelId);
        const options = channelPrivacyOptions(channelId, kind);
        const row = el("div", "channels-field");
        const selected = this.model.destinations[channelId].filter((destination) => draft.selected.includes(getDestinationRefKey(destination.ref)));
        const isChannelStory = channelId === PublishChannelId.TELEGRAM_STORY
            && selected.length > 0
            && selected.every((destination) => destination.kind === TelegramPeerKind.CHANNEL);

        row.appendChild(el("span", "channels-field__label", t("composerPrivacy")));

        if (isChannelStory) {
            const fixed = el("span", "channels-field__fixed", t("composerPrivacyChannel"));

            fixed.title = t("composerPrivacyFixed");
            row.appendChild(fixed);
            return row;
        }

        if (options.length <= 1) {
            const fixed = el("span", "channels-field__fixed", t(privacyLabelKey(options[0] ?? draft.privacy)));

            fixed.title = t("composerPrivacyFixed");
            row.appendChild(fixed);
            return row;
        }

        const select = el("select", "channels-field__select");

        for (const option of options) {
            const item = document.createElement("option");

            item.value = option;
            item.textContent = t(privacyLabelKey(option));
            item.selected = option === draft.privacy;
            select.appendChild(item);
        }

        select.addEventListener("change", () => {
            draft.privacy = normalizePrivacy(draft.channelId, kind, select.value);
            this.options.onChange();
        });
        row.appendChild(select);
        return row;
    }

    private renderStickers(channelId: PublishChannelId, draft: ChannelDraft): HTMLElement {
        const section = el("div", "channels-stickers");
        const head = el("div", "channels-field__head");
        const types = channelStickerTypes(channelId);

        head.appendChild(el("span", "channels-field__label", t("composerStickers")));
        head.appendChild(el("span", "channels-field__hint", t("composerStickersHint")));

        const editor = createStickerEditor(channelId, draft.stickers, () => this.options.onChange());
        const quick = el("div", "channels-sticker-quick");

        for (const type of types) {
            const exists = draft.stickers.some((sticker) => sticker.type === type);

            if (exists) {
                continue;
            }

            const button = el("button", "channels-sticker-quick__add");

            button.type = "button";
            button.append(stickerIcon(type, 12), document.createTextNode(stickerTypeLabel(type)));
            button.addEventListener("click", () => {
                addSticker(draft, type);
                this.render();
                this.options.onChange();
            });
            quick.appendChild(button);
        }

        section.append(head, editor.element);
        return section;
    }

    private renderMedia(
        channelId: PublishChannelId,
        draft: ChannelDraft,
        media: SocialMediaItem[],
        story: boolean
    ): HTMLElement {
        const section = el("div", "channels-media");
        const head = el("div", "channels-field__head");

        head.appendChild(el("span", "channels-field__label", story ? t("composerMediaStory") : t("composerMediaChannel")));
        head.appendChild(el("span", "channels-field__hint", draft.media ? t("composerMediaOwn") : t("composerMediaShared")));
        section.appendChild(head);

        const row = el("div", "channels-media__row");

        media.slice(0, story ? 1 : 10).forEach((item, index) => {
            const thumb = el("div", "channels-media__thumb");
            const dataUrl = mediaDataUrl(item);

            if (dataUrl) {
                const image = document.createElement("img");

                image.src = dataUrl;
                image.alt = "";
                thumb.appendChild(image);
            } else {
                thumb.classList.add(`channels-media__thumb--${(index % 3) + 1}`);
            }

            const remove = el("button", "channels-media__remove", "×");

            remove.type = "button";
            remove.addEventListener("click", () => {
                draft.media = media.filter((_entry, position) => position !== index);
                this.render();
                this.options.onChange();
            });
            thumb.appendChild(remove);
            row.appendChild(thumb);
        });

        const needsMore = story ? media.length === 0 : media.length < 10;

        if (needsMore) {
            const add = el("button", "channels-media__add", "+");

            add.type = "button";
            add.addEventListener("click", () => {
                void pickMediaFiles(!story).then((items) => {
                    if (items.length === 0) {
                        return;
                    }

                    draft.media = story ? [items[0]] : [...media, ...items].slice(0, 10);
                    this.render();
                    this.options.onChange();
                });
            });
            row.appendChild(add);
        }

        if (draft.media) {
            const reset = el("button", "channels-media__reset", t("composerUseSharedMedia"));

            reset.type = "button";
            reset.addEventListener("click", () => {
                draft.media = null;
                this.render();
                this.options.onChange();
            });
            row.appendChild(reset);
        }

        section.appendChild(row);
        return section;
    }

    private renderHints(channelId: PublishChannelId): HTMLElement {
        const list = el("div", "channels-hints");
        const hints = channelHints(this.model, channelId);

        if (hints.length === 0) {
            return list;
        }

        for (const hint of hints) {
            const item = el("div", `channel-hint channel-hint--${hint.severity}`);

            item.append(el("span", "channel-hint__icon", hint.severity === "error" ? "!" : hint.severity === "warning" ? "!" : "✓"));
            item.appendChild(document.createTextNode(t(hint.messageKey, hint.params)));
            list.appendChild(item);
        }

        return list;
    }

    private renderPreview(channelId: PublishChannelId, draft: ChannelDraft, media: SocialMediaItem[]): HTMLElement {
        const wrap = el("div", "channels-preview");
        const label = el("div", "channels-preview__label");
        const destinations = this.model.destinations[channelId] ?? [];
        const selected = destinations.filter((destination) => draft.selected.includes(getDestinationRefKey(destination.ref)));
        const primary = selected[0] ?? destinations[0];
        const profile = primary
            ? { name: primary.title, photoUrl: null as string | null }
            : undefined;

        label.append(networkIcon(getPublishChannel(channelId).network, 13), document.createTextNode(t("composerPreview")));

        const preview = renderPreview(channelId, draft.text, media, draft.stickers, profile);

        if (primary?.ref.type === DestinationRefType.CHANNEL) {
            void sendRuntimeMessage<ChannelPhotoResponse>({
                type: RuntimeMessageType.GET_CHANNEL_PHOTO,
                channelId: primary.ref.channelId
            }).then((response) => {
                if (!response?.dataUrl) {
                    return;
                }

                const avatar = preview.querySelector(".story-preview__avatar, .feed-preview__avatar");

                if (!(avatar instanceof HTMLElement)) {
                    return;
                }

                avatar.textContent = "";
                avatar.appendChild(Object.assign(document.createElement("img"), {
                    className: avatar.classList.contains("feed-preview__avatar") ? "feed-preview__avatar-image" : "story-preview__avatar-image",
                    src: response.dataUrl,
                    alt: ""
                }));
            }).catch(() => undefined);
        }

        wrap.append(label, preview);
        return wrap;
    }
}

function chatKindLabel(kind: string): string {
    if (kind === "CHANNEL") {
        return t("composerChatChannel");
    }

    if (kind === "GROUP") {
        return t("composerChatGroup");
    }

    if (kind === "BOT") {
        return t("composerChatBot");
    }

    return t("composerChatPrivate");
}

function stickerTypeLabel(type: string): string {
    if (type === "mention") {
        return t("composerStickerMention");
    }

    if (type === "hashtag") {
        return t("composerStickerHashtag");
    }

    if (type === "location") {
        return t("composerStickerPlace");
    }

    return t("composerStickerLink");
}
