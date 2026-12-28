import { ArrowLeft, X } from "lucide-static";
import { AccountFeeds, AccountFeedsStatus } from "./AccountFeeds";
import type { DialogsPortFactory } from "./DialogsConnection";
import {
    buildPickerSections,
    getAvatarKey,
    getPeerAvatarKey,
    matchesText,
    normalizeSearchText,
    PickerSectionId,
    type PickerItem,
    type PickerSection
} from "./PickerModel";
import { applyAvatar, applyPickerRowState, createPickerRow, PickerPinToggleClass } from "./PickerRow";
import { PickerPinnedRowClass, PinnedReorder } from "./PinnedReorder";
import { createCaptionEditor, type CaptionEditor } from "./CaptionEditor";
import { capturePickerSendGhost } from "./SendMorph";
import {
    getCachedPickerAvatar,
    hasCachedPickerAvatar,
    loadCachedPickerAvatars,
    setCachedPickerAvatar
} from "./PickerAvatarCache";
import { sendRuntimeMessage } from "../../../core/extension/ExtensionContext";
import { t } from "../../../core/i18n/I18n";
import { createLucideSvgElement } from "../../../core/ui/LucideIcon";
import { getAccountConnections } from "../../../core/storage/Connections";
import { movePinnedRef, savePinnedDestinations, togglePinnedDestination, togglePinnedRef } from "../../../core/storage/Storage";
import type { ExtensionConfig } from "../../../core/types/Config";
import {
    MaxDestinationsPerSend,
    MaxPinnedDestinations,
    getDestinationRefKey,
    type DestinationRef
} from "../../../core/types/DestinationRef";
import { RuntimeMessageType, type ChannelPhotoResponse } from "../../../core/types/Messages";
import { SocialPlatformId } from "../../../platforms/types";

const SEARCH_DEBOUNCE_MS = 250;
const RENDER_BATCH = 80;
const SCROLL_LOAD_THRESHOLD_PX = 120;
const KEY_EVENTS = ["keydown", "keyup", "keypress"] as const;
const SEND_SHORTCUT_LABEL = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ Enter" : "Ctrl+Enter";

/**
 * Footer notice replacing the selection summary until the next selection change.
 */
enum FooterNotice {
    NONE = "NONE",
    SELECTION_LIMIT = "SELECTION_LIMIT",
    PIN_LIMIT = "PIN_LIMIT"
}

/**
 * A destination chosen in the picker.
 */
export interface PickedDestination {
    ref: DestinationRef;
    label: string;
}

/**
 * Options for {@link showDestinationPicker}.
 */
export interface DestinationPickerOptions {
    config: ExtensionConfig;
    platformId?: SocialPlatformId;
    /**
     * Called once with one or more destinations (in selection order), the caption edited in the
     * picker (Telegram HTML; "" when the user left the editor empty) and whether to hide the sent
     * media behind a spoiler.
     */
    onSend(
        destinations: PickedDestination[],
        captionHtml: string,
        hasSpoiler: boolean,
        captionAbove: boolean
    ): void;
    /**
     * Draft caption shown in the editor, usually built with `buildCaptionDraftHtml`.
     */
    initialCaptionHtml?: string;
    /**
     * Hides the caption editor. The send then carries the generated caption and no spoiler or
     * caption-position choice, which is what modes that only need a destination want.
     */
    hideCaption?: boolean;
    /** Overrides the picker title, e.g. when the picker only chooses the channel of a mode. */
    title?: string;
    /** Overrides the confirm button label; the selected count is appended when there is one. */
    sendLabel?: string;
    /** Overrides the dialogs port of each Telegram account (tests). */
    connectDialogs?: DialogsPortFactory;
    /**
     * Overrides how bot channel photos are loaded (tests).
     */
    loadChannelPhoto?: (channelId: string) => Promise<string | null>;
    /**
     * Overrides how a pin to the top is saved (tests).
     */
    savePinToggle?: (ref: DestinationRef) => Promise<unknown>;
    /**
     * Overrides how a new pin order is saved (tests).
     */
    savePinOrder?: (refs: DestinationRef[]) => Promise<unknown>;
}

/**
 * Avatars survive across picker openings and page reloads in the local cache, keyed by
 * {@link getAvatarKey}. Keys already requested in this page are not fetched again.
 */
const requestedAvatars = new Set<string>();

let activePicker: DestinationPickerView | null = null;

/**
 * Opens the destination picker: search bar, Recent / Bot channels / Telegram account sections,
 * live Telegram chats, and multi-select with a "Send to N" action.
 *
 * @param options — Options for the operation.
 */
export function showDestinationPicker(options: DestinationPickerOptions): void {
    closeDestinationPicker();
    activePicker = new DestinationPickerView(options);
}

/**
 * Closes the picker if open; the selection is discarded.
 */
export function closeDestinationPicker(): void {
    activePicker?.destroy();
    activePicker = null;
}

class DestinationPickerView {
    private readonly options: DestinationPickerOptions;
    private readonly overlay: HTMLElement;
    private readonly picker: HTMLElement;
    private readonly titleEl: HTMLElement;
    private readonly backButton: HTMLButtonElement;
    private readonly searchInput: HTMLInputElement;
    private readonly topicSearchInput: HTMLInputElement;
    private readonly list: HTMLElement;
    private readonly footer: HTMLElement;
    private readonly footerCount: HTMLElement;
    private readonly sendButton: HTMLButtonElement;
    private readonly caption: CaptionEditor;
    private readonly accounts: AccountFeeds;
    private readonly reorder: PinnedReorder;
    /**
     * Keys of the visible Pinned rows, in order (for Alt+Arrow moves).
     */
    private pinnedRowKeys: string[] = [];
    private renderPending = false;
    private readonly selection = new Map<string, PickedDestination>();
    private readonly rows = new Map<string, HTMLElement>();
    private flatItems: PickerItem[] = [];
    private activeKey: string | null = null;
    private query = "";
    private topicQuery = "";
    private searchTimer: ReturnType<typeof setTimeout> | null = null;
    private renderLimit = RENDER_BATCH;
    private notice = FooterNotice.NONE;
    private topicParent: PickerItem | null = null;
    private pinned: DestinationRef[];
    private readonly keyHandler = (event: KeyboardEvent): void => this.handleKey(event);
    private readonly outsideClickHandler = (event: MouseEvent): void => this.handleOutsideClick(event);

    /**
     * Builds the picker overlay and starts listening for keys and outside clicks.
     *
     * @param options — Options for the operation.
     */
    public constructor(options: DestinationPickerOptions) {
        this.options = options;
        this.pinned = options.config.pinnedDestinations;
        this.overlay = document.createElement("div");
        this.overlay.className = "x2tg-picker-overlay";

        this.picker = document.createElement("div");
        this.picker.className = "x2tg-picker x2tg-picker--destinations";

        if (!options.hideCaption) {
            this.picker.classList.add("x2tg-picker--with-caption");
        } else {
            this.picker.classList.add("x2tg-picker--channel-only");
        }

        this.picker.setAttribute("role", "dialog");
        this.picker.setAttribute("aria-modal", "true");
        this.picker.setAttribute("aria-label", options.title ?? t("pickerTitle"));

        if (options.platformId === SocialPlatformId.FACEBOOK) {
            this.overlay.classList.add("x2tg-picker-overlay--facebook");
            this.picker.classList.add("x2tg-picker--facebook");
        }

        this.titleEl = document.createElement("h2");
        this.titleEl.className = "x2tg-picker__title";
        this.titleEl.textContent = options.title ?? t("pickerTitle");

        this.backButton = document.createElement("button");
        this.backButton.type = "button";
        this.backButton.className = "x2tg-picker__back";
        this.backButton.title = t("pickerBack");
        this.backButton.setAttribute("aria-label", t("pickerBack"));
        this.backButton.appendChild(createLucideSvgElement(ArrowLeft, 16));
        this.backButton.hidden = true;
        this.backButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.closeTopicView();
        });

        const titleGroup = document.createElement("div");

        titleGroup.className = "x2tg-picker__title-group";
        titleGroup.append(this.backButton, this.titleEl);

        const header = document.createElement("div");
        const closeButton = document.createElement("button");

        header.className = "x2tg-picker__header";
        closeButton.type = "button";
        closeButton.className = "x2tg-picker__close";
        closeButton.title = t("pickerClose");
        closeButton.setAttribute("aria-label", t("pickerClose"));
        closeButton.appendChild(createLucideSvgElement(X, 16));
        closeButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeDestinationPicker();
        });
        header.append(titleGroup, closeButton);

        this.searchInput = document.createElement("input");
        this.searchInput.type = "search";
        this.searchInput.className = "x2tg-picker__search";
        this.searchInput.placeholder = t("pickerSearchPlaceholder");
        this.searchInput.setAttribute("aria-label", t("pickerSearchPlaceholder"));
        this.searchInput.autocomplete = "off";
        this.searchInput.addEventListener("input", () => this.handleQueryChange());

        this.topicSearchInput = document.createElement("input");
        this.topicSearchInput.type = "search";
        this.topicSearchInput.className = "x2tg-picker__search x2tg-picker__topic-search";
        this.topicSearchInput.placeholder = t("pickerTopicSearchPlaceholder");
        this.topicSearchInput.setAttribute("aria-label", t("pickerTopicSearchPlaceholder"));
        this.topicSearchInput.autocomplete = "off";
        this.topicSearchInput.hidden = true;
        this.topicSearchInput.addEventListener("input", () => this.handleTopicQueryChange());

        this.list = document.createElement("div");
        this.list.className = "x2tg-picker__list";
        this.list.setAttribute("role", "listbox");
        this.list.setAttribute("aria-multiselectable", "true");
        this.list.addEventListener("scroll", () => this.handleScroll());

        this.footer = document.createElement("div");
        this.footer.className = "x2tg-picker__footer";
        this.footerCount = document.createElement("span");
        this.footerCount.className = "x2tg-picker__count";
        this.sendButton = document.createElement("button");
        this.sendButton.type = "button";
        this.sendButton.className = "x2tg-picker__send";
        this.sendButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.sendSelection();
        });
        this.footer.append(this.footerCount, this.sendButton);

        this.caption = createCaptionEditor({ initialHtml: options.initialCaptionHtml ?? "" });

        const destinationsColumn = document.createElement("div");
        const body = document.createElement("div");

        destinationsColumn.className = "x2tg-picker__destinations-col";
        destinationsColumn.append(this.searchInput, this.topicSearchInput, this.list);
        body.className = "x2tg-picker__body";
        body.append(destinationsColumn);

        if (!options.hideCaption) {
            body.append(this.caption.element);
        }

        this.picker.append(header, body, this.footer);
        this.overlay.appendChild(this.picker);
        document.body.appendChild(this.overlay);

        this.reorder = new PinnedReorder(this.list, {
            onMove: (fromKey, toKey) => this.movePin(fromKey, toKey),
            onDragEnd: () => {
                if (this.renderPending) {
                    this.render();
                }
            }
        });

        this.accounts = new AccountFeeds(getAccountConnections(options.config).map((connection) => connection.id), {
            onChange: () => this.render(),
            onAvatar: (connectionId, peerId, dataUrl) => {
                const avatarKey = getPeerAvatarKey(connectionId, peerId);

                // The account caches chats without a photo itself, so asking again on a later render is cheap
                // and lets a failed download recover.
                if (!dataUrl) {
                    requestedAvatars.delete(avatarKey);
                    return;
                }

                this.handleAvatar(avatarKey, dataUrl);
            }
        }, options.connectDialogs);

        this.render();
        this.searchInput.focus();

        void loadCachedPickerAvatars().then((added) => {
            if (added && activePicker === this) {
                this.applyCachedAvatars();
            }
        });

        for (const type of KEY_EVENTS) {
            window.addEventListener(type, this.keyHandler, true);
        }

        window.setTimeout(() => {
            if (activePicker === this) {
                document.addEventListener("click", this.outsideClickHandler, true);
            }
        }, 0);
    }

    /**
     * Closes the picker, its account connections, drag handling and caption editor.
     */
    public destroy(): void {
        this.accounts.close();
        this.reorder.destroy();
        this.caption.destroy();
        this.overlay.remove();

        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
        }

        for (const type of KEY_EVENTS) {
            window.removeEventListener(type, this.keyHandler, true);
        }

        document.removeEventListener("click", this.outsideClickHandler, true);
    }

    private render(): void {
        // Rebuilding rows mid-drag would drop the row under the pointer; catch up on drop.
        if (this.reorder.dragging) {
            this.renderPending = true;
            return;
        }

        this.renderPending = false;

        if (this.topicParent) {
            this.renderTopicView();
            return;
        }

        const sections = buildPickerSections({
            channels: this.options.config.channels,
            recentDestinations: this.options.config.recentDestinations,
            pinnedDestinations: this.pinned,
            connections: this.options.config.connections,
            accounts: this.accounts.feeds,
            query: this.query,
            hideRecentChats: this.options.config.hideRecentChats
        });
        const scrollTop = this.list.scrollTop;
        const fragment = document.createDocumentFragment();
        let budget = this.renderLimit;

        this.rows.clear();
        this.flatItems = [];
        this.pinnedRowKeys = [];

        for (const section of sections) {
            const visible = section.items.slice(0, Math.max(0, budget));

            budget -= visible.length;

            if (visible.length === 0) {
                continue;
            }

            fragment.appendChild(this.createSectionTitle(section));

            for (const item of visible) {
                const row = this.createRow(item);

                if (section.id === PickerSectionId.PINNED) {
                    row.classList.add(PickerPinnedRowClass);
                    this.pinnedRowKeys.push(item.key);
                }

                fragment.appendChild(row);
                this.flatItems.push(item);
            }
        }

        const status = this.describeStatus(sections);

        if (status) {
            const statusEl = document.createElement("div");

            statusEl.className = "x2tg-picker__status";
            statusEl.textContent = status;
            fragment.appendChild(statusEl);
        }

        this.list.replaceChildren(fragment);
        this.list.scrollTop = scrollTop;

        if (!this.activeKey || !this.rows.has(this.activeKey)) {
            this.activeKey = this.flatItems[0]?.key ?? null;
        }

        this.refreshRowStates();
        this.refreshFooter();
    }

    /**
     * Opens the second step of the picker: the topic list of one destination.
     */
    private openTopicView(item: PickerItem): void {
        if (!item.topics?.length) {
            return;
        }

        this.topicParent = item;
        this.activeKey = null;
        this.topicQuery = "";
        this.topicSearchInput.value = "";
        this.renderLimit = RENDER_BATCH;
        this.searchInput.hidden = true;
        this.topicSearchInput.hidden = false;
        this.backButton.hidden = false;
        this.titleEl.textContent = t("pickerChooseTopic");
        this.list.scrollTop = 0;
        this.render();
        this.topicSearchInput.focus();
    }

    /**
     * Returns to the main destination list, keeping the topics already selected.
     */
    private closeTopicView(): void {
        if (!this.topicParent) {
            return;
        }

        this.topicParent = null;
        this.activeKey = null;
        this.topicQuery = "";
        this.topicSearchInput.value = "";
        this.renderLimit = RENDER_BATCH;
        this.searchInput.hidden = false;
        this.topicSearchInput.hidden = true;
        this.backButton.hidden = true;
        this.titleEl.textContent = t("pickerTitle");
        this.list.scrollTop = 0;
        this.render();
    }

    /**
     * Renders the topic rows of the current parent, with the general chat first when it is a destination.
     * A topic search narrows the list by title and an empty match shows a dedicated status.
     */
    private renderTopicView(): void {
        const parent = this.topicParent;
        const topics = parent?.topics ?? [];

        if (!parent) {
            return;
        }

        const normalizedQuery = normalizeSearchText(this.topicQuery);
        const generalTitle = normalizeSearchText(t("pickerGeneralChat"));
        const hasGeneralTopic = topics.some((topic) => normalizeSearchText(topic.title) === generalTitle);
        const candidates = parent.isTopicParent || hasGeneralTopic
            ? topics
            : [this.generalTopicItem(parent), ...topics];
        const items = candidates.filter((item) => matchesText(normalizeSearchText(item.title), normalizedQuery));
        const fragment = document.createDocumentFragment();

        this.rows.clear();
        this.flatItems = [];
        this.pinnedRowKeys = [];

        for (const item of items.slice(0, Math.max(0, this.renderLimit))) {
            fragment.appendChild(this.createRow(item));
            this.flatItems.push(item);
        }

        if (items.length === 0) {
            const statusEl = document.createElement("div");

            statusEl.className = "x2tg-picker__status";
            statusEl.textContent = t("pickerNoTopicsFound");
            fragment.appendChild(statusEl);
        }

        this.list.replaceChildren(fragment);

        if (!this.activeKey || !this.rows.has(this.activeKey)) {
            this.activeKey = this.flatItems[0]?.key ?? null;
        }

        this.refreshRowStates();
        this.refreshFooter();
    }

    /**
     * The parent row itself, relabeled so a topic can target the group's general chat.
     */
    private generalTopicItem(parent: PickerItem): PickerItem {
        return {
            ...parent,
            title: t("pickerGeneralChat"),
            isTopic: false,
            topicCount: 0,
            topics: undefined
        };
    }

    /**
     * Clicks a parent with topics open the topic list; other rows toggle selection.
     */
    private activate(item: PickerItem): void {
        if (!this.topicParent && item.topics?.length) {
            this.openTopicView(item);
            return;
        }

        this.toggle(item);
    }

    private createSectionTitle(section: PickerSection): HTMLElement {
        const titleEl = document.createElement("div");
        const titles: Record<PickerSectionId, string> = {
            [PickerSectionId.PINNED]: t("pickerSectionPinned"),
            [PickerSectionId.RECENT]: t("pickerSectionRecent"),
            [PickerSectionId.BOT_CHANNELS]: t("pickerSectionBotChannels"),
            [PickerSectionId.TELEGRAM_ACCOUNT]: t("pickerSectionTelegramAccount")
        };

        titleEl.className = "x2tg-picker__section-title";
        titleEl.textContent = titles[section.id];
        return titleEl;
    }

    private createRow(item: PickerItem): HTMLElement {
        const avatarKey = getAvatarKey(item);
        const selectedTopicCount = item.topics?.filter((topic) => this.selection.has(topic.key)).length ?? 0;
        const row = createPickerRow(item, {
            selected: this.selection.has(item.key),
            active: false,
            pinnedToTop: this.isPinned(item.key),
            selectedTopicCount,
            avatarUrl: avatarKey ? getCachedPickerAvatar(avatarKey) : undefined
        });

        if (avatarKey && !requestedAvatars.has(avatarKey) && !hasCachedPickerAvatar(avatarKey)) {
            this.requestAvatar(item, avatarKey);
        }

        row.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();

            // The drop re-renders rows, so the release click can land on this detached row.
            if (this.reorder.endingDrag) {
                return;
            }

            if (event.target instanceof Element && event.target.closest(`.${PickerPinToggleClass}`)) {
                this.togglePin(item);
            } else {
                this.activate(item);
            }
        });

        this.rows.set(item.key, row);
        return row;
    }

    private describeStatus(sections: PickerSection[]): string | null {
        const status = this.accounts.status;

        if (status === AccountFeedsStatus.CONNECTING) {
            return sections.length > 0 ? null : t("pickerConnecting");
        }

        if (status === AccountFeedsStatus.SIGNED_OUT) {
            return t("pickerSignInHint");
        }

        if (this.accounts.searchPending) {
            return t("pickerSearching");
        }

        if (typeof navigator !== "undefined" && navigator.onLine === false && status !== AccountFeedsStatus.NONE) {
            return t("pickerOffline");
        }

        if (status === AccountFeedsStatus.LOADING) {
            return t("pickerLoadingChats");
        }

        if (sections.length === 0) {
            return this.query ? t("pickerNoResults") : t("pickerEmpty");
        }

        return null;
    }

    private refreshRowStates(): void {
        for (const [key, row] of this.rows) {
            applyPickerRowState(row, { selected: this.selection.has(key), active: key === this.activeKey, pinnedToTop: this.isPinned(key) });
        }

        if (this.activeKey) {
            this.rows.get(this.activeKey)?.scrollIntoView?.({ block: "nearest" });
        }
    }

    private refreshFooter(): void {
        const count = this.selection.size;

        this.footerCount.textContent = describeFooter(count, this.notice);
        this.sendButton.disabled = count === 0;
        this.sendButton.textContent = describeSendLabel(count, this.options.sendLabel);
        this.sendButton.title = SEND_SHORTCUT_LABEL;
    }

    private toggle(item: PickerItem): void {
        if (this.selection.has(item.key)) {
            this.selection.delete(item.key);
            this.notice = FooterNotice.NONE;
        } else
        if (this.selection.size >= MaxDestinationsPerSend) {
            this.notice = FooterNotice.SELECTION_LIMIT;
        } else {
            this.selection.set(item.key, toPicked(item));
            this.notice = FooterNotice.NONE;
        }

        this.activeKey = item.key;
        this.refreshRowStates();
        this.refreshFooter();
    }

    private isPinned(key: string): boolean {
        return this.pinned.some((ref) => getDestinationRefKey(ref) === key);
    }

    /**
     * Pins the row to the top (or unpins it) right away, then saves it for the next pickers.
     */
    private togglePin(item: PickerItem): void {
        const next = togglePinnedRef(this.pinned, item.ref);

        if (next === this.pinned) {
            this.notice = FooterNotice.PIN_LIMIT;
            this.refreshFooter();
            return;
        }

        const save = this.options.savePinToggle ?? togglePinnedDestination;

        this.pinned = next;
        this.notice = FooterNotice.NONE;
        this.activeKey = item.key;
        this.render();
        void save(item.ref).catch((err: unknown) => console.debug("[picker] pin save failed: %O", err));
    }

    /**
     * Moves a pinned row into another pinned row's slot and saves the new order.
     */
    private movePin(fromKey: string, toKey: string): void {
        const next = movePinnedRef(this.pinned, fromKey, toKey);

        if (next === this.pinned) {
            return;
        }

        const save = this.options.savePinOrder ?? savePinnedDestinations;

        this.pinned = next;
        this.activeKey = fromKey;
        this.render();
        void save(next).catch((err: unknown) => console.debug("[picker] pin order save failed: %O", err));
    }

    private sendSelection(): void {
        if (this.selection.size > 0) {
            this.send(Array.from(this.selection.values()));
        }
    }

    private send(destinations: PickedDestination[]): void {
        const onSend = this.options.onSend;
        const hideCaption = this.options.hideCaption === true;
        const captionHtml = hideCaption ? "" : this.caption.getHtml();
        const hasSpoiler = hideCaption ? false : this.caption.getHasSpoiler();
        const captionAbove = hideCaption ? false : this.caption.getCaptionAbove();
        const ghost = capturePickerSendGhost(this.overlay, this.picker);

        closeDestinationPicker();
        // onSend creates the progress toast synchronously, so the ghost can land on it right away.
        onSend(destinations, captionHtml, hasSpoiler, captionAbove);
        ghost?.land();
    }

    private moveActive(delta: number): void {
        if (this.flatItems.length === 0) {
            return;
        }

        const index = this.flatItems.findIndex((item) => item.key === this.activeKey);
        const next = (Math.max(0, index) + delta + this.flatItems.length) % this.flatItems.length;

        this.activeKey = this.flatItems[index === -1 ? 0 : next].key;
        this.refreshRowStates();
    }

    private handleKey(event: KeyboardEvent): void {
        // The caption editor keeps its keys: typing, caret movement and paste must reach it untouched.
        if (this.isCaptionTarget(event.target)) {
            this.handleCaptionKey(event);
            return;
        }

        event.stopPropagation();

        if (event.type !== "keydown") {
            return;
        }

        const activeItem = this.flatItems.find((item) => item.key === this.activeKey);

        if (event.key === "Escape") {
            event.preventDefault();

            if (this.topicParent) {
                this.closeTopicView();
            } else {
                closeDestinationPicker();
            }
        } else
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.altKey) {
            event.preventDefault();

            const index = this.activeKey ? this.pinnedRowKeys.indexOf(this.activeKey) : -1;
            const neighbor = index === -1 ? undefined : this.pinnedRowKeys[index + (event.key === "ArrowDown" ? 1 : -1)];

            if (this.activeKey && neighbor) {
                this.movePin(this.activeKey, neighbor);
            }
        } else
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            this.moveActive(event.key === "ArrowDown" ? 1 : -1);
        } else
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            this.sendShortcut(activeItem);
        } else
        if (event.key === "Enter" && !event.isComposing) {
            event.preventDefault();

            if (activeItem) {
                this.activate(activeItem);
            }
        } else
        if (event.key === " " && activeItem
            && (!this.query || event.target !== this.searchInput)
            && (!this.topicQuery || event.target !== this.topicSearchInput)) {
            event.preventDefault();
            this.activate(activeItem);
        }
    }

    private isCaptionTarget(target: EventTarget | null): boolean {
        return target instanceof Node && this.caption.element.contains(target);
    }

    /**
     * Keys pressed inside the editor only keep the picker shortcuts: Escape closes, Ctrl/Cmd+Enter sends.
     */
    private handleCaptionKey(event: KeyboardEvent): void {
        if (event.type !== "keydown") {
            return;
        }

        if (event.key === "Escape") {
            event.preventDefault();

            if (this.topicParent) {
                this.closeTopicView();
            } else {
                closeDestinationPicker();
            }

            return;
        }

        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            this.sendShortcut(this.flatItems.find((item) => item.key === this.activeKey));
        }
    }

    private sendShortcut(activeItem: PickerItem | undefined): void {
        if (this.selection.size > 0) {
            this.sendSelection();
            return;
        }

        if (activeItem) {
            this.send([toPicked(activeItem)]);
        }
    }

    private handleOutsideClick(event: MouseEvent): void {
        const target = event.target as Node | null;

        // Releasing a drag outside the picker clicks the page; that must not close it.
        if (target && !this.picker.contains(target) && !this.reorder.endingDrag) {
            closeDestinationPicker();
        }
    }

    private handleQueryChange(): void {
        this.query = this.searchInput.value;
        this.renderLimit = RENDER_BATCH;
        this.activeKey = null;
        this.accounts.clearSearch();

        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }

        const trimmed = this.query.trim();

        if (this.accounts.canSearch && trimmed.length >= 2) {
            this.accounts.markSearchPending();
            this.searchTimer = setTimeout(() => {
                this.searchTimer = null;
                this.accounts.search(trimmed);
            }, SEARCH_DEBOUNCE_MS);
        }

        this.render();
    }

    private handleTopicQueryChange(): void {
        this.topicQuery = this.topicSearchInput.value;
        this.renderLimit = RENDER_BATCH;
        this.activeKey = null;
        this.render();
    }

    private requestAvatar(item: PickerItem, avatarKey: string): void {
        if (item.avatarPeerId !== undefined) {
            if (item.hasAvatar && item.avatarConnectionId !== undefined) {
                requestedAvatars.add(avatarKey);
                this.accounts.requestAvatar(item.avatarConnectionId, item.avatarPeerId);
            }

            return;
        }

        if (item.avatarChannelId !== undefined) {
            const loadPhoto = this.options.loadChannelPhoto ?? requestChannelPhoto;

            requestedAvatars.add(avatarKey);
            void loadPhoto(item.avatarChannelId).then((dataUrl) => this.handleAvatar(avatarKey, dataUrl));
        }
    }

    private handleAvatar(avatarKey: string, dataUrl: string | null): void {
        if (!dataUrl) {
            return;
        }

        setCachedPickerAvatar(avatarKey, dataUrl);
        this.applyAvatarToRows(avatarKey, dataUrl);
    }

    private applyCachedAvatars(): void {
        for (const [avatarKey, row] of this.avatarRows()) {
            const dataUrl = getCachedPickerAvatar(avatarKey);

            if (dataUrl) {
                applyAvatar(row, dataUrl);
            }
        }
    }

    private applyAvatarToRows(avatarKey: string, dataUrl: string): void {
        for (const [key, row] of this.avatarRows()) {
            if (key === avatarKey) {
                applyAvatar(row, dataUrl);
            }
        }
    }

    private avatarRows(): [string, HTMLElement][] {
        const result: [string, HTMLElement][] = [];

        for (const item of this.flatItems) {
            const avatarKey = getAvatarKey(item);

            if (!avatarKey) {
                continue;
            }

            const row = this.rows.get(item.key);

            if (row) {
                result.push([avatarKey, row]);
            }
        }

        return result;
    }

    private handleScroll(): void {
        const remaining = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight;

        if (remaining < SCROLL_LOAD_THRESHOLD_PX && this.flatItems.length >= this.renderLimit) {
            this.renderLimit += RENDER_BATCH;
            this.render();
        }
    }
}

function toPicked(item: PickerItem): PickedDestination {
    return { ref: item.ref, label: item.title };
}

function describeSendLabel(count: number, label?: string): string {
    if (label) {
        return count > 0 ? `${label} (${count})` : label;
    }

    return count > 0 ? t("pickerSendToSelected", String(count)) : t("pickerSend");
}

function describeFooter(count: number, notice: FooterNotice): string {
    if (notice === FooterNotice.SELECTION_LIMIT) {
        return t("pickerSelectionLimit", String(MaxDestinationsPerSend));
    }

    if (notice === FooterNotice.PIN_LIMIT) {
        return t("pickerPinLimit", String(MaxPinnedDestinations));
    }

    if (count === 0) {
        return t("pickerSelectHint", SEND_SHORTCUT_LABEL);
    }

    const selected = count === 1 ? t("pickerSelectedOne") : t("pickerSelectedCount", String(count));

    return `${selected} · ${t("pickerSendShortcut", SEND_SHORTCUT_LABEL)}`;
}

async function requestChannelPhoto(channelId: string): Promise<string | null> {
    try {
        const response = await sendRuntimeMessage<ChannelPhotoResponse>({ type: RuntimeMessageType.GET_CHANNEL_PHOTO, channelId });

        return response?.dataUrl ?? null;
    } catch (err) {
        console.debug("[picker] channel photo request failed: %O", err);
        return null;
    }
}

/**
 * Stable dedupe key for a set of destinations (order-insensitive).
 *
 * @param destinations — Destinations.
 * @returns Text value.
 */
export function getDestinationsKey(destinations: PickedDestination[]): string {
    return destinations.map((destination) => getDestinationRefKey(destination.ref)).sort().join("|");
}
