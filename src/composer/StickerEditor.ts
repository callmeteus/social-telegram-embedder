import { stickerIcon } from "./ChannelIcons";
import { fieldsForSticker, storyStickerText, createStorySticker } from "../core/publish/StoryStickers";
import { snapPlacement } from "../core/publish/StoryStickerPlacement";
import { StoryStickerType, type PublishChannelId, type StorySticker } from "../core/types/Publish";
import { channelStickerLimit, channelStickerTypes } from "./ComposerModel";

/**
 * Sticker editor mounted inside a story channel tab.
 */
export interface StickerEditor {
    element: HTMLElement;
    /**
     * Redraws chips and rows from the current array.
     */
    refresh(): void;
}

const FieldPlaceholders: Record<string, string> = {
    composerStickerTitle: "Título (opcional)",
    composerStickerUrl: "https://…",
    composerStickerMention: "@usuario",
    composerStickerHashtag: "#tag",
    composerStickerPlace: "Nome do local",
    composerStickerAddress: "Endereço (opcional)",
    composerStickerCoordinates: "lat,lng",
    composerStickerTelegramPost: "https://t.me/canal/123"
};

/**
 * Builds the sticker editor for a story channel.
 *
 * @param channelId - Channel identifier.
 * @param stickers - Story stickers.
 * @param onChange - Called after a sticker changes.
 * @returns The sticker editor.
 */
export function createStickerEditor(
    channelId: PublishChannelId,
    stickers: StorySticker[],
    onChange: () => void
): StickerEditor {
    const element = document.createElement("div");
    const canvas = document.createElement("div");
    const safe = document.createElement("span");
    const guideV = document.createElement("span");
    const guideH = document.createElement("span");
    const side = document.createElement("div");
    const rows = document.createElement("div");
    const adds = document.createElement("div");
    const coords = document.createElement("span");

    element.className = "sticker-editor";
    canvas.className = "sticker-editor__canvas";
    safe.className = "sticker-editor__safe";
    guideV.className = "sticker-editor__guide sticker-editor__guide--v";
    guideH.className = "sticker-editor__guide sticker-editor__guide--h";
    side.className = "sticker-editor__side";
    rows.className = "sticker-editor__rows";
    adds.className = "sticker-editor__adds";
    coords.className = "sticker-editor__coords";
    canvas.append(safe, guideV, guideH);
    side.append(rows, adds, coords);
    element.append(canvas, side);

    const chipNodes = new Map<string, HTMLElement>();
    let dragging: { sticker: StorySticker; chip: HTMLElement } | null = null;

    const syncCoords = (sticker: StorySticker | undefined): void => {
        coords.textContent = sticker
            ? `x ${Math.round(sticker.placement.x * 100)}% · y ${Math.round(sticker.placement.y * 100)}%`
            : "";
    };

    const positionChip = (sticker: StorySticker, chip: HTMLElement): void => {
        chip.style.left = `${sticker.placement.x * 100}%`;
        chip.style.top = `${sticker.placement.y * 100}%`;
    };

    const buildChips = (): void => {
        for (const [id, chip] of chipNodes) {
            if (!stickers.some((sticker) => sticker.id === id)) {
                chip.remove();
                chipNodes.delete(id);
            }
        }

        for (const sticker of stickers) {
            let chip = chipNodes.get(sticker.id);

            if (!chip) {
                chip = document.createElement("span");
                chip.className = "sticker-editor__chip";
                chip.addEventListener("pointerdown", (event) => {
                    event.preventDefault();
                    dragging = { sticker, chip: chip as HTMLElement };
                    (chip as HTMLElement).setPointerCapture(event.pointerId);
                });
                chip.addEventListener("pointermove", (event) => {
                    if (!dragging) {
                        return;
                    }

                    const rect = canvas.getBoundingClientRect();
                    const raw = {
                        x: (event.clientX - rect.left) / rect.width,
                        y: (event.clientY - rect.top) / rect.height
                    };
                    const snapped = snapPlacement(raw);

                    dragging.sticker.placement = snapped.placement;
                    guideV.dataset.on = String(snapped.snappedX);
                    guideH.dataset.on = String(snapped.snappedY);
                    positionChip(dragging.sticker, chip as HTMLElement);
                    syncCoords(dragging.sticker);
                    onChange();
                });
                chip.addEventListener("pointerup", () => {
                    dragging = null;
                    guideV.dataset.on = "false";
                    guideH.dataset.on = "false";
                    onChange();
                });

                canvas.appendChild(chip);
                chipNodes.set(sticker.id, chip);
            }

            chip.textContent = storyStickerText(sticker);
            positionChip(sticker, chip);
        }
    };

    const buildRows = (): void => {
        rows.replaceChildren();

        for (const sticker of stickers) {
            const row = document.createElement("div");
            const type = document.createElement("span");
            const fields = document.createElement("div");
            const remove = document.createElement("button");

            row.className = "sticker-editor__row";
            fields.className = "sticker-editor__fields";
            type.className = "sticker-editor__type";
            type.append(stickerIcon(sticker.type, 13));

            for (const field of fieldsForSticker(sticker.type)) {
                const input = document.createElement("input");

                input.type = "text";
                input.value = sticker[field.key] ?? "";
                input.placeholder = FieldPlaceholders[field.placeholderKey] ?? field.placeholderKey;
                input.spellcheck = false;
                input.addEventListener("input", () => {
                    sticker[field.key] = input.value;
                    buildChips();
                    syncCoords(sticker);
                    onChange();
                });
                fields.appendChild(input);
            }

            remove.type = "button";
            remove.className = "sticker-editor__remove";
            remove.textContent = "×";
            remove.setAttribute("aria-label", "Remover sticker");
            remove.addEventListener("click", () => {
                const index = stickers.indexOf(sticker);

                if (index >= 0) {
                    stickers.splice(index, 1);
                }

                buildRows();
                buildChips();
                syncCoords(stickers[0]);
                onChange();
            });

            row.append(type, fields, remove);
            rows.appendChild(row);
        }
    };

    const buildAdds = (): void => {
        adds.replaceChildren();

        const limit = channelStickerLimit(channelId);

        for (const type of channelStickerTypes(channelId)) {
            const exists = stickers.some((sticker) => sticker.type === type);
            const button = document.createElement("button");

            button.type = "button";
            button.className = "sticker-editor__add";
            button.disabled = exists || stickers.length >= limit;
            button.append(stickerIcon(type, 12), document.createTextNode(typeLabel(type)));
            button.addEventListener("click", () => {
                stickers.push(createStorySticker(type));
                buildRows();
                buildChips();
                buildAdds();
                syncCoords(stickers[stickers.length - 1]);
                onChange();
            });
            adds.appendChild(button);
        }
    };

    const refresh = (): void => {
        buildChips();
        buildRows();
        buildAdds();
        syncCoords(stickers[0]);
    };

    refresh();

    return { element, refresh };
}

function typeLabel(type: StoryStickerType): string {
    switch (type) {
        case StoryStickerType.MENTION:
            return "Menção";
        case StoryStickerType.HASHTAG:
            return "Hashtag";
        case StoryStickerType.LOCATION:
            return "Local";
        case StoryStickerType.TELEGRAM_POST:
            return "Post";
        default:
            return "Link";
    }
}
