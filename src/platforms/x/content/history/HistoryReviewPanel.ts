import { X } from "lucide-static";
import { t } from "../../../../core/i18n/I18n";
import { createLucideSvgElement } from "../../../../core/ui/LucideIcon";
import type { HistoryCard } from "./HistoryCard";

/** Panel callbacks; the session owns the flow and the panel only reports clicks. */
export interface HistoryReviewPanelCallbacks {
    onYes(): void;
    onNo(): void;
    onClose(): void;
    /** Called with the image to send alone, or null to send every image. */
    onMediaChoice(index: number | null): void;
}

/** Most thumbnails shown for one post; the rest are summarized. */
const MAX_THUMBNAILS = 4;

/**
 * Floating panel of the history review: the post being reviewed, its media, the progress and the
 * yes/no pair that walks the history.
 */
export class HistoryReviewPanel {
    /** Root element mounted once at the start of the session. */
    public readonly element: HTMLElement;
    private readonly callbacks: HistoryReviewPanelCallbacks;
    private readonly progressEl: HTMLElement;
    private readonly cardEl: HTMLElement;
    private readonly mediaEl: HTMLElement;
    private readonly authorEl: HTMLElement;
    private readonly textEl: HTMLElement;
    private readonly statusEl: HTMLElement;
    private readonly actionsEl: HTMLElement;
    private readonly yesButton: HTMLButtonElement;
    private readonly noButton: HTMLButtonElement;
    private card: HistoryCard | null = null;
    private selectedIndex: number | null = null;

    public constructor(callbacks: HistoryReviewPanelCallbacks) {
        this.callbacks = callbacks;
        this.element = document.createElement("section");
        this.element.className = "x2tg-history-panel";
        this.element.setAttribute("role", "region");
        this.element.setAttribute("aria-label", t("historyModeTitle"));

        const header = document.createElement("div");
        const title = document.createElement("span");
        const closeButton = document.createElement("button");

        header.className = "x2tg-history-panel__header";
        title.className = "x2tg-history-panel__title";
        title.textContent = t("historyModeTitle");

        this.progressEl = document.createElement("span");
        this.progressEl.className = "x2tg-history-panel__progress";

        closeButton.type = "button";
        closeButton.className = "x2tg-history-panel__close";
        closeButton.title = t("historyModeStop");
        closeButton.setAttribute("aria-label", t("historyModeStop"));
        closeButton.appendChild(createLucideSvgElement(X, 14));
        closeButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            callbacks.onClose();
        });

        header.append(title, this.progressEl, closeButton);

        this.cardEl = document.createElement("div");
        this.cardEl.className = "x2tg-history-panel__card";

        this.mediaEl = document.createElement("div");
        this.mediaEl.className = "x2tg-history-panel__media";

        this.authorEl = document.createElement("div");
        this.authorEl.className = "x2tg-history-panel__author";

        this.textEl = document.createElement("div");
        this.textEl.className = "x2tg-history-panel__text";

        this.cardEl.append(this.mediaEl, this.authorEl, this.textEl);

        this.statusEl = document.createElement("div");
        this.statusEl.className = "x2tg-history-panel__status";
        this.statusEl.setAttribute("aria-live", "polite");

        this.actionsEl = document.createElement("div");
        this.actionsEl.className = "x2tg-history-panel__actions";

        this.noButton = document.createElement("button");
        this.noButton.type = "button";
        this.noButton.className = "x2tg-history-panel__answer x2tg-history-panel__answer--no";
        this.noButton.textContent = t("historyModeNo");
        this.noButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            callbacks.onNo();
        });

        this.yesButton = document.createElement("button");
        this.yesButton.type = "button";
        this.yesButton.className = "x2tg-history-panel__answer x2tg-history-panel__answer--yes";
        this.yesButton.textContent = t("historyModeYes");
        this.yesButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            callbacks.onYes();
        });

        this.actionsEl.append(this.noButton, this.yesButton);

        // Keep the press from reaching any X navigation handler under the panel.
        for (const button of [this.noButton, this.yesButton, closeButton]) {
            for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
                button.addEventListener(type, (event) => {
                    event.stopPropagation();
                });
            }
        }

        this.element.append(header, this.cardEl, this.statusEl, this.actionsEl);

        this.setProgress(0, 0);
        this.setStatus(t("historyModeLoading"));
    }

    /**
     * Shows the post being reviewed, with its media thumbnails and text. Images become selectable
     * when the post holds more than one, so the user can send one of them or all of them.
     */
    public setCard(card: HistoryCard | null, selectedIndex: number | null = null): void {
        this.card = card;
        this.selectedIndex = selectedIndex;
        this.renderCard();
    }

    /**
     * Updates the "sent / seen" counters.
     */
    public setProgress(sent: number, seen: number): void {
        this.progressEl.textContent = t("historyModeProgress", [String(sent), String(seen)]);
    }

    /**
     * Sets the aria-live status line; null clears it.
     */
    public setStatus(status: string | null): void {
        this.statusEl.textContent = status ?? "";
    }

    /**
     * Disables the answers while a send is in flight (or while the feed loads).
     */
    public setBusy(busy: boolean): void {
        this.yesButton.disabled = busy;
        this.noButton.disabled = busy;
    }

    /**
     * Ends the review: hides the card and answers, keeps the closing control.
     */
    public setFinished(finished: boolean): void {
        this.element.classList.toggle("x2tg-history-panel--finished", finished);
        this.cardEl.hidden = finished;
        this.actionsEl.hidden = finished;
        this.setBusy(finished);
    }

    /**
     * Removes the panel from the page.
     */
    public destroy(): void {
        this.element.remove();
    }

    private renderCard(): void {
        this.mediaEl.replaceChildren();
        this.authorEl.textContent = "";
        this.textEl.textContent = "";

        const card = this.card;

        if (!card) {
            this.cardEl.hidden = true;
            return;
        }

        this.cardEl.hidden = false;

        // Splitting the media only works when the DOM holds every attachment and they are photos.
        const canChoose = card.sendUrls.length > 1 && !card.hasVideo && card.hiddenMedia === 0;

        for (const [index, url] of card.previewUrls.slice(0, MAX_THUMBNAILS).entries()) {
            this.mediaEl.appendChild(canChoose ? this.createThumbButton(index, url) : this.createThumbImage(url, index));
        }

        if (card.previewUrls.length > MAX_THUMBNAILS) {
            const extra = document.createElement("span");

            extra.className = "x2tg-history-panel__media-extra";
            extra.textContent = `+${card.previewUrls.length - MAX_THUMBNAILS}`;
            this.mediaEl.appendChild(extra);
        }

        if (canChoose) {
            this.mediaEl.appendChild(this.createAllButton(card));
        }

        this.mediaEl.hidden = card.previewUrls.length === 0;
        this.authorEl.textContent = card.author ?? card.url;
        this.textEl.textContent = card.body || t("historyModeNoText");
    }

    private createThumbImage(url: string, index: number): HTMLImageElement {
        const image = document.createElement("img");

        image.src = url;
        image.alt = t("historyModeImageLabel", String(index + 1));
        image.loading = "eager";
        image.referrerPolicy = "no-referrer";

        return image;
    }

    private createThumbButton(index: number, url: string): HTMLButtonElement {
        const button = document.createElement("button");
        const selected = this.selectedIndex === index;

        button.type = "button";
        button.className = "x2tg-history-panel__thumb";
        button.setAttribute("aria-pressed", String(selected));
        button.title = t("historyModeImageOnly", String(index + 1));

        if (selected) {
            button.classList.add("x2tg-history-panel__thumb--selected");
        }

        button.appendChild(this.createThumbImage(url, index));
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();

            const next = this.selectedIndex === index ? null : index;

            this.selectedIndex = next;
            this.renderCard();
            this.callbacks.onMediaChoice(next);
        });

        return button;
    }

    private createAllButton(card: HistoryCard): HTMLButtonElement {
        const button = document.createElement("button");
        const selected = this.selectedIndex === null;

        button.type = "button";
        button.className = "x2tg-history-panel__all";
        button.textContent = t("historyModeAllImages", String(card.sendUrls.length));
        button.setAttribute("aria-pressed", String(selected));

        if (selected) {
            button.classList.add("x2tg-history-panel__all--selected");
        }

        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.selectedIndex = null;
            this.renderCard();
            this.callbacks.onMediaChoice(null);
        });

        return button;
    }
}
