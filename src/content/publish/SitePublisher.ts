import { PublishKind, PublishPrivacy } from "../../core/types/Publish";
import type { SitePublishMedia, SitePublishPayload, SitePublishResponse } from "../../core/types/SitePublish";
import { SocialNetworkId } from "../../core/types/SocialNetwork";

const ComposerTimeoutMs = 25_000;

/**
 * Waits for a selector to appear in the page.
 */
function waitFor<T extends Element>(selector: string, timeoutMs: number = ComposerTimeoutMs): Promise<T | null> {
    return new Promise((resolve) => {
        const existing = document.querySelector<T>(selector);

        if (existing) {
            resolve(existing);
            return;
        }

        const observer = new MutationObserver(() => {
            const found = document.querySelector<T>(selector);

            if (found) {
                observer.disconnect();
                resolve(found);
            }
        });

        observer.observe(document.documentElement, { childList: true, subtree: true });
        setTimeout(() => {
            observer.disconnect();
            resolve(null);
        }, timeoutMs);
    });
}

/**
 * Writes text into a contenteditable editor, keeping the framework in sync.
 */
function setContentEditable(element: HTMLElement, text: string): boolean {
    element.focus();

    const selection = window.getSelection();
    const range = document.createRange();

    range.selectNodeContents(element);
    selection?.removeAllRanges();
    selection?.addRange(range);

    try {
        document.execCommand("insertText", false, text);
        return true;
    } catch {
        element.textContent = text;
        element.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
        return true;
    }
}

/**
 * Writes text into a textarea through the native setter so React picks it up.
 */
function setTextarea(element: HTMLTextAreaElement, text: string): void {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;

    element.focus();
    setter?.call(element, text);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
}

function base64ToFile(media: SitePublishMedia, index: number): File {
    const binary = atob(media.base64);
    const bytes = new Uint8Array(binary.length);

    for (let offset = 0; offset < binary.length; offset++) {
        bytes[offset] = binary.charCodeAt(offset);
    }

    const extension = media.kind === "video" ? "mp4" : "jpg";

    return new File([bytes], `x2tg-${index}.${extension}`, { type: media.mimeType });
}

/**
 * Attaches files to a file input through a DataTransfer.
 */
function attachFiles(input: HTMLInputElement, media: SitePublishMedia[]): boolean {
    if (media.length === 0) {
        return true;
    }

    try {
        const transfer = new DataTransfer();

        media.forEach((item, index) => transfer.items.add(base64ToFile(item, index)));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
    } catch (err) {
        console.debug("[publish] attach files failed: %O", err);
        return false;
    }
}

function findByText(selector: string, texts: string[]): HTMLElement | null {
    const normalized = texts.map((text) => text.toLowerCase());

    for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
        const label = `${element.textContent ?? ""} ${element.getAttribute("aria-label") ?? ""}`.toLowerCase();

        if (normalized.some((text) => label.includes(text))) {
            return element;
        }
    }

    return null;
}

function click(element: HTMLElement | null): boolean {
    if (!element) {
        return false;
    }

    element.click();
    return true;
}

/**
 * Pre-fills the X composer. X has no per-post audience, so privacy is always applied.
 */
async function prefillX(payload: SitePublishPayload): Promise<SitePublishResponse> {
    const editor = await waitFor<HTMLElement>('[data-testid="tweetTextarea_0"], [contenteditable="true"][role="textbox"]');

    if (!editor) {
        return { ok: false, error: "siteLayoutChanged" };
    }

    setContentEditable(editor, payload.text);

    const fileInput = document.querySelector<HTMLInputElement>('input[data-testid="fileInput"], input[type="file"]');

    if (fileInput && !attachFiles(fileInput, payload.media)) {
        return { ok: false, error: "siteMediaFailed" };
    }

    return {
        ok: true,
        privacyApplied: true,
        stickersApplied: payload.stickers.length === 0
    };
}

const FacebookPrivacyLabels: Record<string, string[]> = {
    [PublishPrivacy.FRIENDS]: ["amigos", "friends"],
    [PublishPrivacy.FRIENDS_EXCEPT]: ["amigos exceto", "friends except"],
    [PublishPrivacy.FRIENDS_SPECIFIC]: ["amigos específicos", "specific friends"],
    [PublishPrivacy.ONLY_ME]: ["só eu", "only me"],
    [PublishPrivacy.PUBLIC]: ["público", "public"]
};

/**
 * Tries to set the Facebook audience, returning false when the selector is missing.
 */
async function applyFacebookPrivacy(privacy: PublishPrivacy | undefined): Promise<boolean> {
    if (!privacy || privacy === PublishPrivacy.PUBLIC) {
        return true;
    }

    const openButton = findByText('[aria-label*="privacidade" i], [aria-label*="privacy" i], [aria-label*="Quem pode ver" i]', ["privacidade", "privacy", "quem pode ver", "who can see"]);

    if (!openButton) {
        return false;
    }

    openButton.click();
    await new Promise((resolve) => setTimeout(resolve, 600));

    const labels = FacebookPrivacyLabels[privacy] ?? [];
    const option = findByText('[role="menuitemradio"], [role="menuitem"], [role="option"]', labels);

    if (!option) {
        document.body.click();
        return false;
    }

    option.click();
    return true;
}

/**
 * Pre-fills the Facebook composer for a profile feed or story.
 */
async function prefillFacebook(payload: SitePublishPayload): Promise<SitePublishResponse> {
    const editor = await waitFor<HTMLElement>('[role="dialog"] [contenteditable="true"], [contenteditable="true"][data-lexical-editor="true"]');

    if (!editor) {
        return { ok: false, error: "siteLayoutChanged" };
    }

    setContentEditable(editor, payload.text);

    const fileInput = document.querySelector<HTMLInputElement>('[role="dialog"] input[type="file"], input[type="file"][accept*="image"]');

    if (fileInput && !attachFiles(fileInput, payload.media)) {
        return { ok: false, error: "siteMediaFailed" };
    }

    const privacyApplied = payload.kind === PublishKind.STORY
        ? await applyFacebookPrivacy(payload.privacy)
        : await applyFacebookPrivacy(payload.privacy);

    return {
        ok: true,
        privacyApplied,
        stickersApplied: payload.stickers.length === 0
    };
}

/**
 * Pre-fills the Instagram composer for a feed post or story.
 */
async function prefillInstagram(payload: SitePublishPayload): Promise<SitePublishResponse> {
    if (payload.kind === PublishKind.STORY) {
        const storyEntry = findByText('button, a, [role="button"]', ["story", "seu story", "your story"]);

        if (!storyEntry) {
            return { ok: false, error: "siteStoryUnavailable" };
        }

        storyEntry.click();
        await new Promise((resolve) => setTimeout(resolve, 1200));
    }

    const fileInput = await waitFor<HTMLInputElement>('input[type="file"]');

    if (!fileInput) {
        return { ok: false, error: "siteLayoutChanged" };
    }

    if (!attachFiles(fileInput, payload.media)) {
        return { ok: false, error: "siteMediaFailed" };
    }

    await new Promise((resolve) => setTimeout(resolve, 1500));

    if (payload.kind === PublishKind.FEED) {
        click(findByText('button, [role="button"]', ["next", "avançar", "seguinte"]));
        await new Promise((resolve) => setTimeout(resolve, 900));
        click(findByText('button, [role="button"]', ["next", "avançar", "seguinte"]));
        await new Promise((resolve) => setTimeout(resolve, 900));
    }

    const caption = await waitFor<HTMLTextAreaElement>('textarea[aria-label*="caption" i], textarea[aria-label*="legenda" i]');

    if (caption) {
        setTextarea(caption, payload.text);
    }

    let privacyApplied = true;

    if (payload.kind === PublishKind.STORY && payload.privacy === PublishPrivacy.CLOSE_FRIENDS) {
        const toggle = findByText('[role="switch"], [role="checkbox"], button', ["close friends", "melhores amigos"]);

        if (toggle) {
            toggle.click();
        } else {
            privacyApplied = false;
        }
    }

    return {
        ok: true,
        privacyApplied,
        stickersApplied: payload.stickers.length === 0
    };
}

/**
 * Routes a publish request to the network driver.
 *
 * @param payload - Site publish payload.
 * @returns Resolves with the result.
 */
export async function prefillSiteComposer(payload: SitePublishPayload): Promise<SitePublishResponse> {
    try {
        if (payload.network === SocialNetworkId.X) {
            return await prefillX(payload);
        }

        if (payload.network === SocialNetworkId.FACEBOOK) {
            return await prefillFacebook(payload);
        }

        if (payload.network === SocialNetworkId.INSTAGRAM) {
            return await prefillInstagram(payload);
        }

        return { ok: false, error: "siteUnsupportedNetwork" };
    } catch (err) {
        console.debug("[publish] prefill failed: %O", err);
        return { ok: false, error: "siteLayoutChanged" };
    }
}
