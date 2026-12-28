import { runtime } from "../core/extension/BrowserApi";
import { RuntimeMessageType } from "../core/types";

/**
 * Asks the service worker to close this tab and reload the extension, falling
 * back to a direct reload when the worker does not handle the message.
 */
async function requestReload(): Promise<void> {
    try {
        const response: unknown = await runtime.sendMessage({ type: RuntimeMessageType.DEV_RELOAD });

        if (response && typeof response === "object" && Reflect.get(response, "ok") === true) {
            return;
        }
    } catch {
        // Fall through to a direct reload.
    }

    runtime.reload();
}

void requestReload();
