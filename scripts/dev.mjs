import { spawn, spawnSync } from "node:child_process";
import { watch } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
    copyStaticAssets,
    dist,
    getBundleOptions,
    root,
    staticAssetPaths
} from "./build-lib.mjs";
import * as esbuild from "esbuild";
import { DEV_RELOAD_URL } from "./dev-reload-config.mjs";
import { startDevReloadServer } from "./dev-reload-server.mjs";
import { OPTIONS_DEV_PORT } from "./options-dev-port.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const STATIC_COPY_DEBOUNCE_MS = 200;
const ICONS_PATH = join(root, "icons");

let staticCopyTimer = null;
let initialReloadRequested = false;
let notifyBuildReady = () => {};

/**
 * Triggers one reload through the normal script so the running extension picks
 * up the development bundle that contains the auto-reload client.
 */
function requestInitialExtensionReload() {
    if (process.platform !== "win32") {
        return;
    }

    const scriptPath = join(__dirname, "reload-chrome-extension.ps1");
    const child = spawn("powershell", ["-ExecutionPolicy", "Bypass", "-File", scriptPath], {
        cwd: root,
        windowsHide: true,
        stdio: "ignore"
    });

    child.on("error", () => {
        console.debug("[dev] could not start the initial extension reload script");
    });
    child.on("exit", (code) => {
        if (code === 0) {
            console.log("[dev] running extension reloaded once to activate auto-reload");
        } else {
            console.warn("[dev] initial extension reload failed; use Ctrl+Shift+U or Load unpacked once");
        }
    });
}

/**
 * Debounces static asset copies triggered by file watchers and esbuild.
 */
function scheduleStaticCopy(reason) {
    if (staticCopyTimer) {
        clearTimeout(staticCopyTimer);
    }

    staticCopyTimer = setTimeout(async () => {
        await copyStaticAssets();
        console.log(`[dev] static assets updated (${reason})`);
        notifyBuildReady(reason);
    }, STATIC_COPY_DEBOUNCE_MS);
}

/**
 * Generates extension icons once before starting watchers.
 */
function generateIconsOnce() {
    const result = spawnSync(process.execPath, [join(__dirname, "generate-icons.mjs")], {
        cwd: root,
        stdio: "inherit"
    });

    if (result.status !== 0) {
        process.exit(result.status ?? 1);
    }
}

/**
 * Watches non-bundled assets such as manifest, locales, and CSS.
 */
function watchStaticAssets() {
    for (const assetPath of staticAssetPaths) {
        if (assetPath === ICONS_PATH) {
            continue;
        }

        watch(assetPath, { recursive: true }, () => {
            scheduleStaticCopy(assetPath.replace(root, "").replace(/^[/\\]/, ""));
        });
    }
}

generateIconsOnce();
await copyStaticAssets();

let reloadServer;

try {
    reloadServer = await startDevReloadServer();
} catch (error) {
    console.error("[dev] could not start the extension reload server: %O", error);
    process.exit(1);
}

notifyBuildReady = () => {
    reloadServer.notifyBuild();

    if (!initialReloadRequested) {
        initialReloadRequested = true;
        requestInitialExtensionReload();
    }
};

const context = await esbuild.context({
    ...getBundleOptions({ devAutoReloadUrl: DEV_RELOAD_URL }),
    plugins: [
        {
            name: "dev-copy-static-on-rebuild",
            setup(build) {
                build.onEnd((result) => {
                    if (result.errors.length === 0) {
                        scheduleStaticCopy("esbuild");
                        console.log(`[dev] rebuild complete -> ${dist}`);
                    }
                });
            }
        }
    ]
});

await context.watch();
watchStaticAssets();

const optionsDevPort = Number(process.env.OPTIONS_DEV_PORT ?? OPTIONS_DEV_PORT);

startOptionsViteServer(optionsDevPort);

console.log("[dev] extension: auto-reloads after rebuilds (Ctrl+Shift+U still reloads manually)");
console.log(`[dev] options UI: http://localhost:${optionsDevPort}/dev.html?popup=1 (Vite hot reload)`);

/**
 * Serves the options page in the browser with chrome.* shims for layout iteration.
 */
function startOptionsViteServer(port) {
    const viteCli = join(root, "node_modules", "vite", "bin", "vite.js");
    const viteProcess = spawn(
        process.execPath,
        [viteCli, "--config", "vite.options.config.ts"],
        {
            cwd: root,
            stdio: "inherit",
            env: {
                ...process.env,
                OPTIONS_DEV_PORT: String(port)
            }
        }
    );

    viteProcess.on("exit", (code) => {
        if (code && code !== 0) {
            console.error(`[dev] Vite options server exited with code ${code}`);
        }
    });
}
