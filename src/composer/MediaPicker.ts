import type { SocialMediaItem } from "../platforms/types";

/**
 * Largest file the composer accepts for one media item.
 *
 * @returns Resolves with the result.
 */
export const MaxComposerMediaBytes = 4 * 1024 * 1024;

/**
 * Reads a file into a composer media item.
 *
 * @param file - File chosen by the user.
 * @returns Media item read from the file.
 */
export function readMediaFile(file: File): Promise<SocialMediaItem> {
    return new Promise((resolve, reject) => {
        if (file.size > MaxComposerMediaBytes) {
            reject(new Error("composerErrorMediaTooLarge"));
            return;
        }

        const reader = new FileReader();

        reader.onerror = () => reject(new Error("composerErrorMediaReadFailed"));
        reader.onload = () => {
            const result = String(reader.result ?? "");
            const base64 = result.includes(",") ? result.slice(result.indexOf(",") + 1) : result;

            resolve({
                kind: file.type.startsWith("video/") ? "video" : "photo",
                url: "",
                inlineBlob: {
                    base64,
                    mimeType: file.type || "image/jpeg"
                }
            });
        };
        reader.readAsDataURL(file);
    });
}

/**
 * Opens a file picker and resolves with the chosen files as media items.
 *
 * @param multiple - Whether several files may be selected.
 * @returns Chosen media items.
 */
export function pickMediaFiles(multiple: boolean): Promise<SocialMediaItem[]> {
    return new Promise((resolve) => {
        const input = document.createElement("input");

        input.type = "file";
        input.accept = "image/*,video/*";
        input.multiple = multiple;
        input.addEventListener("change", () => {
            const files = Array.from(input.files ?? []);

            void Promise.all(files.map(readMediaFile)).then(resolve).catch(() => resolve([]));
        });
        input.click();
    });
}

/**
 * Builds a data URL for an inline media item.
 *
 * @param item - Media item.
 * @returns Data URL, or null without inline bytes.
 */
export function mediaDataUrl(item: SocialMediaItem): string | null {
    return item.inlineBlob ? `data:${item.inlineBlob.mimeType};base64,${item.inlineBlob.base64}` : null;
}
