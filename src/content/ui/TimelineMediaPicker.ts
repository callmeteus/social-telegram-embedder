import { X } from "lucide-static";
import { t } from "../../core/i18n/I18n";
import { createLucideSvgElement } from "../../core/ui/LucideIcon";
import { SocialPlatformId } from "../../platforms/types";

let activeOverlay: HTMLElement | null = null;
let outsideClickHandler: ((event: MouseEvent) => void) | null = null;
let keyboardHandler: ((event: KeyboardEvent) => void) | null = null;
let keyUpHandler: ((event: KeyboardEvent) => void) | null = null;
let blurHandler: (() => void) | null = null;

/**
 * An image offered by the media picker: a plain URL, or the preview shown in the post paired with
 * the high-resolution URL used for the send.
 */
export type TimelineMediaChoice = string | { previewUrl: string; sendUrl: string };

/**
 * Asks whether to send every timeline photo, a single selected image, or a multi-selection
 * picked while holding Ctrl/Cmd.
 */
export function showTimelineMediaPicker(
    photoUrls: TimelineMediaChoice[],
    onAll: () => void,
    onOne: (photoUrl: string) => void,
    platformId: SocialPlatformId = SocialPlatformId.X,
    onSelected?: (photoUrls: string[]) => void
): void {
    closeTimelineMediaPicker();

    if (photoUrls.length < 2) {
        return;
    }

    const photos = photoUrls.map(toChoice);
    const selectedIndexes = new Set<number>();
    const thumbButtons: HTMLButtonElement[] = [];
    let ctrlHeld = false;

    const overlay = document.createElement("div");
    overlay.className = "x2tg-picker-overlay";

    if (platformId === SocialPlatformId.FACEBOOK) {
        overlay.classList.add("x2tg-picker-overlay--facebook");
    }

    const picker = document.createElement("div");
    picker.className = "x2tg-picker x2tg-picker--media-choice";

    if (platformId === SocialPlatformId.FACEBOOK) {
        picker.classList.add("x2tg-picker--facebook");
    }

    picker.setAttribute("role", "dialog");
    picker.setAttribute("aria-modal", "true");
    picker.setAttribute("aria-label", t("xMediaChoiceTitle"));

    const title = document.createElement("h2");
    title.className = "x2tg-picker__title";
    title.textContent = t("xMediaChoiceTitle");

    const titleGroup = document.createElement("div");
    titleGroup.className = "x2tg-picker__title-group";
    titleGroup.appendChild(title);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "x2tg-picker__close";
    closeButton.title = t("pickerClose");
    closeButton.setAttribute("aria-label", t("pickerClose"));
    closeButton.appendChild(createLucideSvgElement(X, 16));
    closeButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeTimelineMediaPicker();
    });

    const header = document.createElement("div");
    header.className = "x2tg-picker__header";
    header.append(titleGroup, closeButton);
    picker.appendChild(header);

    const body = document.createElement("div");
    body.className = "x2tg-picker__media-body";
    picker.appendChild(body);

    const allButton = document.createElement("button");
    allButton.type = "button";
    allButton.className = "x2tg-picker__all-button";
    allButton.textContent = photos.length === 2
        ? t("xMediaChoiceBothTwo")
        : t("xMediaChoiceAll", String(photos.length));
    allButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeTimelineMediaPicker();
        onAll();
    });
    body.appendChild(allButton);

    const oneLabel = document.createElement("div");
    oneLabel.className = "x2tg-picker__subtitle";
    oneLabel.textContent = t("xMediaChoiceOne");
    body.appendChild(oneLabel);

    const sendSelectedButton = onSelected ? document.createElement("button") : null;
    const footer = document.createElement("div");
    footer.className = "x2tg-picker__footer x2tg-picker__footer--media-choice";
    footer.hidden = true;

    const updateMultiState = () => {
        picker.classList.toggle("x2tg-picker--multi-active", ctrlHeld);
        hint.classList.toggle("x2tg-picker__multi-hint--active", ctrlHeld);
    };

    const updateSendSelectedButton = () => {
        if (!sendSelectedButton) {
            return;
        }

        const count = selectedIndexes.size;
        footer.hidden = count === 0;
        sendSelectedButton.hidden = count === 0;
        sendSelectedButton.disabled = count === 0;
        sendSelectedButton.textContent = t("xMediaChoiceSendSelected", String(count));
    };

    const setCtrlHeld = (held: boolean) => {
        if (ctrlHeld === held) {
            return;
        }

        ctrlHeld = held;
        updateMultiState();
    };

    const toggleSelection = (index: number) => {
        if (selectedIndexes.has(index)) {
            selectedIndexes.delete(index);
        } else {
            selectedIndexes.add(index);
        }

        const thumbButton = thumbButtons[index];
        const isSelected = selectedIndexes.has(index);
        thumbButton.classList.toggle("x2tg-picker__thumb--selected", isSelected);
        thumbButton.setAttribute("aria-pressed", String(isSelected));
        updateSendSelectedButton();
    };

    const hint = document.createElement("div");
    hint.className = "x2tg-picker__multi-hint";

    const hintKey = document.createElement("kbd");
    hintKey.className = "x2tg-picker__kbd";
    hintKey.textContent = "Ctrl";

    const hintText = document.createElement("span");
    hintText.className = "x2tg-picker__multi-hint-text";
    hintText.textContent = t("xMediaChoiceMultiHint");

    hint.appendChild(hintKey);
    hint.appendChild(hintText);
    body.appendChild(hint);

    const thumbRow = document.createElement("div");
    thumbRow.className = "x2tg-picker__thumb-row";

    for (const [index, photo] of photos.entries()) {
        const thumbButton = document.createElement("button");
        thumbButton.type = "button";
        thumbButton.className = "x2tg-picker__thumb";
        thumbButton.setAttribute("aria-label", t("xMediaChoiceImageLabel", String(index + 1)));
        thumbButton.setAttribute("aria-pressed", "false");

        const image = document.createElement("img");
        image.src = photo.previewUrl;
        image.alt = "";
        image.loading = "eager";
        thumbButton.appendChild(image);

        if (onSelected) {
            const check = document.createElement("span");
            check.className = "x2tg-picker__thumb-check";
            check.appendChild(createCheckIcon());
            thumbButton.appendChild(check);
        }

        thumbButton.addEventListener("click", (event) => {
            const multiSelect = event.ctrlKey || event.metaKey;

            if (multiSelect && onSelected) {
                event.preventDefault();
                event.stopPropagation();
                setCtrlHeld(true);
                toggleSelection(index);
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            closeTimelineMediaPicker();
            onOne(photo.sendUrl);
        });

        thumbButtons.push(thumbButton);
        thumbRow.appendChild(thumbButton);
    }

    body.appendChild(thumbRow);

    if (sendSelectedButton) {
        sendSelectedButton.type = "button";
        sendSelectedButton.className = "x2tg-picker__send-selected";
        sendSelectedButton.hidden = true;
        sendSelectedButton.disabled = true;
        sendSelectedButton.textContent = t("xMediaChoiceSendSelected", "0");
        sendSelectedButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();

            if (selectedIndexes.size === 0 || !onSelected) {
                return;
            }

            const selectedUrls = Array.from(selectedIndexes)
                .sort((a, b) => a - b)
                .map((index) => photos[index].sendUrl);
            closeTimelineMediaPicker();
            onSelected(selectedUrls);
        });
        footer.appendChild(sendSelectedButton);
        picker.appendChild(footer);
    }

    overlay.appendChild(picker);
    document.body.appendChild(overlay);
    activeOverlay = overlay;

    outsideClickHandler = (event: MouseEvent) => {
        const target = event.target as Node | null;

        if (!target || picker.contains(target)) {
            return;
        }

        closeTimelineMediaPicker();
    };

    keyboardHandler = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
            event.preventDefault();
            closeTimelineMediaPicker();
            return;
        }

        if (event.key === "Control" || event.key === "Meta") {
            setCtrlHeld(true);
        }
    };

    keyUpHandler = (event: KeyboardEvent) => {
        if (event.key === "Control" || event.key === "Meta") {
            setCtrlHeld(false);
        }
    };

    blurHandler = () => {
        setCtrlHeld(false);
    };

    window.setTimeout(() => {
        if (outsideClickHandler) {
            document.addEventListener("click", outsideClickHandler, true);
        }
    }, 0);

    document.addEventListener("keydown", keyboardHandler, true);
    document.addEventListener("keyup", keyUpHandler, true);
    window.addEventListener("blur", blurHandler);
}

function createCheckIcon(): SVGSVGElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M5 12l5 5L20 7");
    svg.appendChild(path);

    return svg;
}

function toChoice(choice: TimelineMediaChoice): { previewUrl: string; sendUrl: string } {
    return typeof choice === "string" ? { previewUrl: choice, sendUrl: choice } : choice;
}

/**
 * Closes the active timeline media picker if present.
 */
export function closeTimelineMediaPicker(): void {
    if (activeOverlay) {
        activeOverlay.remove();
        activeOverlay = null;
    }

    if (outsideClickHandler) {
        document.removeEventListener("click", outsideClickHandler, true);
        outsideClickHandler = null;
    }

    if (keyboardHandler) {
        document.removeEventListener("keydown", keyboardHandler, true);
        keyboardHandler = null;
    }

    if (keyUpHandler) {
        document.removeEventListener("keyup", keyUpHandler, true);
        keyUpHandler = null;
    }

    if (blurHandler) {
        window.removeEventListener("blur", blurHandler);
        blurHandler = null;
    }
}
