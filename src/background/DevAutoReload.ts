import { runtime, storage } from "../core/extension/BrowserApi";

declare const __DEV_AUTO_RELOAD_URL__: string;

const STORAGE_KEY = "devAutoReloadBuild";
const RECONNECT_DELAY_MS = 1000;
const KEEPALIVE_INTERVAL_MS = 20_000;

/**
 * Build token pushed by the development reload server.
 */
export interface DevAutoReloadMessage {
    session: string;
    build: number;
}

/**
 * Action the service worker should take for an incoming build token.
 */
export type DevAutoReloadDecision = "ignore" | "adopt" | "reload";

/**
 * Validates a value coming from extension storage or a WebSocket message.
 *
 * @param value — Untrusted value.
 * @returns Parsed message, or null when the value is invalid.
 */
export function parseDevAutoReloadMessage(value: unknown): DevAutoReloadMessage | null {
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return null;
        }
    }

    if (!value || typeof value !== "object") {
        return null;
    }

    const session: unknown = Reflect.get(value, "session");
    const build: unknown = Reflect.get(value, "build");

    if (typeof session !== "string" || !session) {
        return null;
    }

    if (typeof build !== "number" || !Number.isInteger(build) || build < 0) {
        return null;
    }

    return {
        session,
        build
    };
}

/**
 * Decides whether a build token should reload the extension.
 *
 * A new server session only becomes the baseline so restarting the
 * development server does not reload the extension by itself.
 *
 * @param current — Last seen build token, if any.
 * @param next — Incoming build token.
 * @returns Decision for the service worker.
 */
export function decideDevAutoReloadAction(
    current: DevAutoReloadMessage | undefined,
    next: DevAutoReloadMessage
): DevAutoReloadDecision {
    if (!current || current.session !== next.session) {
        return "adopt";
    }

    return next.build > current.build ? "reload" : "ignore";
}

async function loadState(): Promise<DevAutoReloadMessage | undefined> {
    try {
        const stored = await storage.local.get(STORAGE_KEY);

        return parseDevAutoReloadMessage(stored?.[STORAGE_KEY]) ?? undefined;
    } catch {
        return undefined;
    }
}

async function saveState(state: DevAutoReloadMessage): Promise<void> {
    try {
        await storage.local.set({ [STORAGE_KEY]: state });
    } catch {
        // Storage failures must not prevent the reload.
    }
}

async function connect(url: string): Promise<void> {
    let current = await loadState();
    let reloading = false;
    let keepAlive: ReturnType<typeof setInterval> | undefined;
    let socket: WebSocket;

    try {
        socket = new WebSocket(url);
    } catch {
        setTimeout(() => void connect(url), RECONNECT_DELAY_MS);
        return;
    }

    const stopKeepAlive = (): void => {
        if (keepAlive !== undefined) {
            clearInterval(keepAlive);
            keepAlive = undefined;
        }
    };

    socket.addEventListener("open", () => {
        keepAlive = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
                socket.send("keepalive");
            }
        }, KEEPALIVE_INTERVAL_MS);
    });

    socket.addEventListener("message", (event) => {
        if (reloading) {
            return;
        }

        const message = parseDevAutoReloadMessage(event.data);
        const decision = message ? decideDevAutoReloadAction(current, message) : "ignore";

        if (!message || decision === "ignore") {
            return;
        }

        current = message;

        if (decision === "reload") {
            reloading = true;
            stopKeepAlive();
        }

        void saveState(message).finally(() => {
            if (decision === "reload") {
                runtime.reload();
            }
        });
    });

    socket.addEventListener("close", () => {
        stopKeepAlive();

        if (!reloading) {
            setTimeout(() => void connect(url), RECONNECT_DELAY_MS);
        }
    });

    socket.addEventListener("error", () => {
        try {
            socket.close();
        } catch {
            // Closing an already closed socket is harmless.
        }
    });
}

/**
 * Connects the service worker to the development reload server when the bundle
 * was built by `scripts/dev.mjs`. Production builds pass an empty URL and do
 * nothing.
 *
 * @param url — Reload WebSocket URL baked into development bundles.
 */
export function startDevAutoReload(
    url: string = typeof __DEV_AUTO_RELOAD_URL__ === "string" ? __DEV_AUTO_RELOAD_URL__ : ""
): void {
    if (!url) {
        return;
    }

    void connect(url);
}
