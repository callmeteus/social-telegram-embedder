import { tabs } from "../core/extension/BrowserApi";
import { getContentScriptMatches } from "../platforms/manifest";

/**
 * Reloads every open tab the content script runs on after an extension update.
 *
 * After chrome.runtime.reload, tabs that were already open keep the previous
 * content script and stylesheet until the page refreshes, which makes rebuilds
 * look like they never applied. Reloading the matching tabs gives them a clean
 * injection of the new build without any manual refresh.
 *
 * @returns The number of tabs requested to reload.
 */
export async function reloadMatchingTabs(): Promise<number> {
    let openTabs: chrome.tabs.Tab[];

    try {
        openTabs = await tabs.query({ url: getContentScriptMatches() });
    } catch (err) {
        console.error("[tabs] failed to list tabs for content reload: %O", err);
        return 0;
    }

    let requested = 0;

    for (const tab of openTabs) {
        if (tab.id === undefined) {
            continue;
        }

        try {
            await tabs.reload(tab.id);
            requested++;
        } catch (err) {
            // Tabs the extension cannot touch (discarded, chrome://) are skipped.
            console.debug("[tabs] failed to reload tab %s: %O", tab.id, err);
        }
    }

    return requested;
}
