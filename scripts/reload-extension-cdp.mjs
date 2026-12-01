import { readFileSync } from "node:fs";
import { join } from "node:path";

const ports = [9222, 9223, 9229, 9224];
const repoRoot = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const distPath = join(repoRoot, "dist").replace(/\\/g, "/");
const prefsPath = join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/User Data/Default/Secure Preferences");

function findExtensionId() {
    const prefs = JSON.parse(readFileSync(prefsPath, "utf8"));
    const settings = prefs?.extensions?.settings ?? {};

    for (const [id, entry] of Object.entries(settings)) {
        const path = entry?.path;

        if (!path) {
            continue;
        }

        if (path.replace(/\\/g, "/") === distPath) {
            return id;
        }
    }

    return null;
}

async function listTargets(port) {
    try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) });

        if (!response.ok) {
            return null;
        }

        return await response.json();
    } catch {
        return null;
    }
}

function evaluateReload(webSocketUrl) {
    return new Promise((resolve) => {
        const socket = new WebSocket(webSocketUrl);
        const timer = setTimeout(() => {
            try {
                socket.close();
            } catch {
                // Ignore close errors.
            }

            resolve(false);
        }, 5000);

        socket.addEventListener("open", () => {
            socket.send(JSON.stringify({
                id: 1,
                method: "Runtime.evaluate",
                params: {
                    expression: "chrome.runtime.reload()",
                    awaitPromise: false
                }
            }));
        });

        socket.addEventListener("message", () => {
            clearTimeout(timer);
            socket.close();
            resolve(true);
        });

        socket.addEventListener("error", () => {
            clearTimeout(timer);
            resolve(false);
        });
    });
}

const extensionId = findExtensionId();

if (!extensionId) {
    console.error("Extension from dist is not installed in the Chrome Default profile.");
    process.exit(1);
}

for (const port of ports) {
    const targets = await listTargets(port);

    if (!targets) {
        continue;
    }

    const target = targets.find((entry) => typeof entry.url === "string" && entry.url.startsWith(`chrome-extension://${extensionId}/`));

    if (!target?.webSocketDebuggerUrl) {
        continue;
    }

    if (await evaluateReload(target.webSocketDebuggerUrl)) {
        console.log(`Reloaded ${extensionId} through CDP on port ${port} (no window opened)`);
        process.exit(0);
    }
}

process.exit(2);
