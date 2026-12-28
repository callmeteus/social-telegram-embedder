/**
 * Send animation: the picker panel flies into the "sending" toast in the page corner, so the
 * user sees where the send went instead of the dialog just vanishing.
 */

const MORPH_MS = 300;
const CROSSFADE_MS = 120;
const BACKDROP_FADE_MS = 220;
const REDUCED_FADE_MS = 160;
const EASE_MORPH = "cubic-bezier(0.33, 0.33, 0.67, 0.67)";
const LATEST_TOAST_SELECTOR = ".x2tg-toast-container > .x2tg-toast:last-child";

/** Snapshot of the picker taken right before it closes. */
export interface PickerSendGhost {
    /** Animates the snapshot into the newest toast, then removes it. */
    land(): void;
}

function prefersReducedMotion(): boolean {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Cloning drops scroll offsets; restore them so the list does not jump to the top on the first frame.
 */
function copyScrollPositions(source: HTMLElement, clone: HTMLElement): void {
    clone.scrollTop = source.scrollTop;

    const sourceNodes = source.querySelectorAll("*");
    const cloneNodes = clone.querySelectorAll("*");

    sourceNodes.forEach((node, index) => {
        if (node.scrollTop > 0 && cloneNodes[index]) {
            cloneNodes[index].scrollTop = node.scrollTop;
        }
    });
}

function fadeOutAndRemove(element: HTMLElement, duration: number): void {
    element.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" })
        .finished
        .then(() => element.remove(), () => element.remove());
}

/**
 * Copies the open picker (panel and backdrop) into inert page-level elements that outlive it.
 * The ghost is a shell that morphs its size and radius into the toast, while a fixed-size clone
 * of the panel content fades out inside it without reflowing.
 * Returns null where the browser cannot animate (tests), so the picker just closes.
 */
export function capturePickerSendGhost(overlay: HTMLElement, panel: HTMLElement): PickerSendGhost | null {
    if (typeof panel.animate !== "function" || !panel.isConnected) {
        return null;
    }

    const from = panel.getBoundingClientRect();
    const backdrop = overlay.cloneNode(false) as HTMLElement;
    const ghost = panel.cloneNode(false) as HTMLElement;
    const content = panel.cloneNode(true) as HTMLElement;

    for (const element of [backdrop, ghost, content]) {
        element.setAttribute("aria-hidden", "true");
        element.setAttribute("inert", "");
        element.style.pointerEvents = "none";
    }

    ghost.removeAttribute("role");
    ghost.removeAttribute("aria-modal");

    copyScrollPositions(panel, content);

    Object.assign(content.style, {
        position: "absolute",
        left: "-1px",
        top: "-1px",
        boxSizing: "border-box",
        width: `${from.width}px`,
        height: `${from.height}px`,
        minWidth: "0",
        maxWidth: "none",
        margin: "0",
        borderColor: "transparent",
        borderRadius: "0",
        background: "transparent",
        boxShadow: "none",
        transformOrigin: "top left",
        pointerEvents: "none",
        willChange: "opacity, transform"
    });

    ghost.replaceChildren(content);

    Object.assign(ghost.style, {
        position: "fixed",
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        minWidth: "0",
        maxWidth: "none",
        maxHeight: "none",
        margin: "0",
        padding: "0",
        boxSizing: "border-box",
        overflow: "hidden",
        zIndex: "100002",
        transformOrigin: "top left",
        willChange: "transform, width, height, border-radius, opacity"
    });

    document.body.append(backdrop, ghost);

    return {
        land: () => landGhost(ghost, content, backdrop, from)
    };
}

function landGhost(
    ghost: HTMLElement,
    content: HTMLElement,
    backdrop: HTMLElement,
    from: DOMRect
): void {
    const toast = document.querySelector<HTMLElement>(LATEST_TOAST_SELECTOR);

    fadeOutAndRemove(backdrop, BACKDROP_FADE_MS);

    if (prefersReducedMotion() || !toast || from.width === 0 || from.height === 0) {
        fadeOutAndRemove(ghost, REDUCED_FADE_MS);
        toast?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_FADE_MS, easing: "ease-out" });
        return;
    }

    const to = toast.getBoundingClientRect();
    const toastStyle = window.getComputedStyle(toast);
    const panelStyle = window.getComputedStyle(ghost);
    const total = MORPH_MS + CROSSFADE_MS;
    const landedTransform = `translate(${to.left - from.left}px, ${to.top - from.top}px)`;
    const contentScale = Math.min(0.55, Math.max(0.18, to.width / Math.max(1, from.width)));

    // The panel contents shrink with the morphing shell and only fade near the landing, so the
    // whole dialog visibly transforms into the toast instead of teleporting as an empty box.
    content.animate([
        { transform: "scale(1)", opacity: 1, easing: EASE_MORPH },
        { transform: `scale(${contentScale})`, opacity: 0.9, offset: 0.72 },
        { transform: `scale(${contentScale})`, opacity: 0 }
    ], { duration: total, fill: "forwards" });

    ghost.animate([
        {
            transform: "translate(0px, 0px)",
            width: `${from.width}px`,
            height: `${from.height}px`,
            borderRadius: panelStyle.borderRadius,
            backgroundColor: panelStyle.backgroundColor,
            borderColor: panelStyle.borderColor,
            boxShadow: panelStyle.boxShadow,
            opacity: 1,
            easing: EASE_MORPH
        },
        {
            transform: landedTransform,
            width: `${to.width}px`,
            height: `${to.height}px`,
            borderRadius: toastStyle.borderRadius,
            backgroundColor: toastStyle.backgroundColor,
            borderColor: toastStyle.borderColor,
            boxShadow: toastStyle.boxShadow,
            opacity: 1,
            offset: MORPH_MS / total
        },
        {
            transform: landedTransform,
            width: `${to.width}px`,
            height: `${to.height}px`,
            borderRadius: toastStyle.borderRadius,
            backgroundColor: toastStyle.backgroundColor,
            borderColor: toastStyle.borderColor,
            boxShadow: toastStyle.boxShadow,
            opacity: 0
        }
    ], { duration: total, fill: "forwards" })
        .finished
        .then(() => ghost.remove(), () => ghost.remove());

    // Hidden while the panel travels, then cross-faded in as the panel lands on it.
    toast.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: CROSSFADE_MS,
        delay: MORPH_MS - CROSSFADE_MS / 2,
        easing: "ease-out",
        fill: "backwards"
    });
}
