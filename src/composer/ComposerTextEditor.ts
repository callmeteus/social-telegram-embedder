import { Bold, Check, Code, Eraser, Eye, Italic, Link2, Quote, Strikethrough, Terminal, Underline } from "lucide-static";
import { captionHtmlFromElement, renderCaptionHtml } from "../content/ui/picker/CaptionEditor";
import { decodeCaptionText, TelegramCaptionLimit } from "../core/telegram/CaptionHtml";
import { t } from "../core/i18n/I18n";
import { createLucideSvgElement } from "../core/ui/LucideIcon";

/**
 * Options for the composer rich text editor.
 */
export interface ComposerTextEditorOptions {
    initialHtml?: string;
    placeholder?: string;
    minHeight?: number;
    onChange?(html: string): void;
}

/**
 * Rich text editor used by the composer, with Telegram formatting tools.
 */
export interface ComposerTextEditor {
    element: HTMLElement;
    getHtml(): string;
    setHtml(html: string): void;
    focus(): void;
}

interface ToolbarAction {
    icon: string;
    titleKey: string;
    run(): void;
    pressedCommand?: string;
}

/**
 * Builds a contenteditable editor with Telegram formatting: bold, italic, underline,
 * strikethrough, spoiler, code, pre, quote and links.
 *
 * @param options - Initial HTML, placeholder and change callback.
 * @returns The editor controller.
 */
export function createComposerTextEditor(options: ComposerTextEditorOptions = {}): ComposerTextEditor {
    const element = document.createElement("div");
    const frame = document.createElement("div");
    const toolbar = document.createElement("div");
    const editor = document.createElement("div");
    const footer = document.createElement("div");
    const count = document.createElement("span");
    const linkBar = document.createElement("div");
    const linkInput = document.createElement("input");
    const linkApply = document.createElement("button");
    const buttons = new Map<string, HTMLButtonElement>();
    let savedRange: Range | null = null;

    element.className = "composer-editor";
    frame.className = "composer-editor__frame";
    toolbar.className = "composer-editor__toolbar";
    editor.className = "composer-editor__surface";
    editor.contentEditable = "true";
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-multiline", "true");
    editor.setAttribute("aria-label", options.placeholder ?? "");
    editor.dataset.placeholder = options.placeholder ?? "";
    editor.style.minHeight = `${options.minHeight ?? 150}px`;
    editor.spellcheck = false;
    footer.className = "composer-editor__footer";
    count.className = "composer-editor__count";
    linkBar.className = "composer-editor__linkbar";
    linkBar.hidden = true;
    linkInput.type = "url";
    linkInput.className = "composer-editor__linkinput";
    linkInput.placeholder = "https://…";
    linkApply.type = "button";
    linkApply.className = "composer-editor__linkapply";
    linkApply.title = t("composerApplyLink");
    linkApply.setAttribute("aria-label", t("composerApplyLink"));
    linkApply.appendChild(createLucideSvgElement(Check, 14));

    const actions: ToolbarAction[] = [
        {
            icon: Bold,
            titleKey: "captionBold",
            run: () => exec("bold"),
            pressedCommand: "bold"
        },
        {
            icon: Italic,
            titleKey: "composerItalic",
            run: () => exec("italic"),
            pressedCommand: "italic"
        },
        {
            icon: Underline,
            titleKey: "composerUnderline",
            run: () => exec("underline"),
            pressedCommand: "underline"
        },
        {
            icon: Strikethrough,
            titleKey: "composerStrike",
            run: () => exec("strikeThrough"),
            pressedCommand: "strikeThrough"
        },
        {
            icon: Eye,
            titleKey: "composerSpoiler",
            run: () => wrapSelection("span", "tg-spoiler")
        },
        {
            icon: Code,
            titleKey: "composerCode",
            run: () => wrapSelection("code")
        },
        {
            icon: Terminal,
            titleKey: "composerPre",
            run: () => wrapSelection("pre")
        },
        {
            icon: Quote,
            titleKey: "composerQuote",
            run: () => wrapSelection("blockquote")
        },
        {
            icon: Link2,
            titleKey: "composerLink",
            run: () => openLinkBar()
        },
        {
            icon: Eraser,
            titleKey: "composerClearFormatting",
            run: () => clearFormatting()
        }
    ];

    for (const action of actions) {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "composer-editor__tool";
        button.title = t(action.titleKey);
        button.setAttribute("aria-label", t(action.titleKey));

        if (action.pressedCommand) {
            button.setAttribute("aria-pressed", "false");
            buttons.set(action.pressedCommand, button);
        }

        button.appendChild(createLucideSvgElement(action.icon, 14));
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            action.run();
            refresh();
        });
        toolbar.appendChild(button);
    }

    footer.append(count);
    linkBar.append(linkInput, linkApply);
    frame.append(toolbar, editor, linkBar);
    element.append(frame, footer);

    const syncLinkBar = (): void => {
        linkBar.hidden = true;
        linkInput.value = "";
    };

    const openLinkBar = (): void => {
        const selection = window.getSelection();

        savedRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
        linkBar.hidden = false;
        linkInput.focus();
    };

    linkApply.addEventListener("click", () => {
        const url = linkInput.value.trim();

        if (!/^https?:\/\//i.test(url)) {
            linkInput.dataset.invalid = "true";
            linkInput.focus();
            return;
        }

        editor.focus();

        if (savedRange) {
            const selection = window.getSelection();

            selection?.removeAllRanges();
            selection?.addRange(savedRange);
        }

        wrapSelection("a", undefined, url);
        syncLinkBar();
        refresh();
        options.onChange?.(captionHtmlFromElement(editor));
    });

    const refresh = (): void => {
        const html = captionHtmlFromElement(editor);
        const length = decodeCaptionText(html.replace(/<[^>]*>/g, "")).length;

        count.textContent = `${length} / ${TelegramCaptionLimit}`;
        count.classList.toggle("composer-editor__count--limit", length >= TelegramCaptionLimit);

        for (const [command, button] of buttons) {
            button.setAttribute("aria-pressed", String(isCommandActive(command)));
        }
    };

    const exec = (command: string): void => {
        editor.focus();

        try {
            document.execCommand(command);
        } catch (err) {
            console.debug("[composer] command %s failed: %O", command, err);
        }
    };

    const wrapSelection = (tag: string, className?: string, href?: string): void => {
        editor.focus();

        const selection = window.getSelection();

        if (!selection || selection.rangeCount === 0) {
            return;
        }

        const range = selection.getRangeAt(0);

        if (!editor.contains(range.commonAncestorContainer)) {
            return;
        }

        const wrapper = document.createElement(tag);

        if (className) {
            wrapper.className = className;
        }

        if (href) {
            wrapper.setAttribute("href", href);
        }

        if (range.collapsed) {
            wrapper.textContent = href ?? "";
            range.insertNode(wrapper);
        } else {
            wrapper.appendChild(range.extractContents());
            range.insertNode(wrapper);
        }

        const next = document.createRange();

        next.selectNodeContents(wrapper);
        selection.removeAllRanges();
        selection.addRange(next);
    };

    const clearFormatting = (): void => {
        exec("removeFormat");

        try {
            document.execCommand("unlink");
        } catch {
            // Ignore unsupported unlink.
        }
    };

    const handleInput = (): void => {
        refresh();
        options.onChange?.(captionHtmlFromElement(editor));
    };
    const handlePaste = (event: ClipboardEvent): void => {
        event.preventDefault();
        insertPlainText(editor, event.clipboardData?.getData("text/plain") ?? "");
        refresh();
        options.onChange?.(captionHtmlFromElement(editor));
    };
    const handleSelection = (): void => {
        if (document.activeElement === editor || editor.contains(document.activeElement)) {
            refresh();
        }
    };

    editor.addEventListener("input", handleInput);
    editor.addEventListener("paste", handlePaste);
    document.addEventListener("selectionchange", handleSelection);

    renderCaptionHtml(editor, options.initialHtml ?? "");
    refresh();

    return {
        element,
        getHtml: () => captionHtmlFromElement(editor),
        setHtml: (html: string) => {
            renderCaptionHtml(editor, html);
            refresh();
        },
        focus: () => {
            editor.focus();
        }
    };
}

function isCommandActive(command: string): boolean {
    try {
        return typeof document.queryCommandState === "function" && document.queryCommandState(command);
    } catch {
        return false;
    }
}

function insertPlainText(editor: HTMLElement, text: string): void {
    try {
        document.execCommand("insertText", false, text);
        return;
    } catch (err) {
        console.debug("[composer] paste fallback: %O", err);
    }

    editor.appendChild(document.createTextNode(text));
}
