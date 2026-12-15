import {
    getExtensionUrl,
    getExtensionVersion,
    openOptionsPage as openExtensionOptionsPage,
    tabs
} from "../core/extension/BrowserApi";
import { isExtensionContextValid } from "../core/extension/ExtensionContext";
import { buildExtensionDiagnostics, toDiagnosticRows } from "../core/diagnostics/ExtensionDiagnostics";
import { renderDiagnosticRows } from "../core/diagnostics/renderDiagnosticRows";
import { getUiLanguage, t } from "../core/i18n/I18n";
import { isConfigReady, loadConfig } from "../core/storage/Storage";
import { hasTelegramApiCredentials } from "../core/telegram-user/Credentials";
import { resolvePopupStatus, type PopupStatus } from "./SiteStatus";
import { checkForUpdate } from "../core/update/UpdateCheck";

const statusCard = document.querySelector<HTMLElement>("#status-card");
const statusBadge = document.querySelector<HTMLElement>("#status-badge");
const statusTitle = document.querySelector<HTMLElement>("#status-title");
const statusSite = document.querySelector<HTMLElement>("#status-site");
const statusHost = document.querySelector<HTMLElement>("#status-host");
const statusDescription = document.querySelector<HTMLElement>("#status-description");
const openSettings = document.querySelector<HTMLButtonElement>("#open-settings");
const diagnosticsRows = document.querySelector<HTMLElement>("#diagnostics-rows");
const updateBanner = document.querySelector<HTMLButtonElement>("#popup-update");
const updateLabel = document.querySelector<HTMLElement>("#popup-update-label");

void init();

/**
 * Shows the installed version next to the tagline so bug reports include it.
 */
function applyExtensionVersion(): void {
    const element = document.querySelector<HTMLElement>("#popup-version");

    if (element) {
        element.textContent = t("popupVersion", getExtensionVersion());
    }
}

/**
 * Reads the active tab and renders the site status on popup open.
 */
async function init(): Promise<void> {
    applyStaticI18n();
    applyExtensionVersion();
    openSettings?.addEventListener("click", openOptionsPage);

    const url = await getActiveTabUrl();
    let configReady = false;

    try {
        const config = await loadConfig();

        configReady = isConfigReady(config);
        renderDiagnostics(config);
    } catch (err) {
        console.error("[popup] could not load config: %O", err);
    }

    renderStatus(resolvePopupStatus(url, configReady));
    void renderUpdateBanner();
}

/**
 * Shows an "update available" banner when a newer release exists on GitHub.
 *
 * The banner opens the release page, where the new package can be downloaded.
 * Silent auto-update only applies to packaged installs (see manifest update_url);
 * unpacked installs surface the new version here instead.
 */
async function renderUpdateBanner(): Promise<void> {
    if (!updateBanner || !updateLabel) {
        return;
    }

    const status = await checkForUpdate(getExtensionVersion()).catch(() => null);

    if (!status?.updateAvailable || !status.latestVersion) {
        return;
    }

    updateLabel.textContent = t("popupUpdateAvailable", `v${status.latestVersion}`);
    updateBanner.hidden = false;
    updateBanner.addEventListener("click", () => {
        const releaseUrl = status.releaseUrl;

        if (releaseUrl) {
            void tabs.create({ url: releaseUrl });
        }
    });
}

/**
 * Renders the redacted diagnostics panel. Credentials are only checked for presence.
 */
async function renderDiagnostics(config: Awaited<ReturnType<typeof loadConfig>>): Promise<void> {
    let credentialsConfigured = false;

    try {
        credentialsConfigured = await hasTelegramApiCredentials();
    } catch (err) {
        console.error("[popup] could not check credentials: %O", err);
    }

    const diagnostics = buildExtensionDiagnostics({
        version: getExtensionVersion(),
        credentialsConfigured,
        config
    });

    renderDiagnosticRows(diagnosticsRows, toDiagnosticRows(diagnostics));
}

/**
 * Returns the URL of the active tab in the current window, when the browser exposes it.
 */
async function getActiveTabUrl(): Promise<string | undefined> {
    try {
        const [tab] = await tabs.query({ active: true, currentWindow: true });

        return tab?.url;
    } catch (err) {
        console.error("[popup] could not read the active tab: %O", err);
        return undefined;
    }
}

/**
 * Applies localized copy to the static popup markup.
 */
function applyStaticI18n(): void {
    const uiLanguage = getUiLanguage();

    document.documentElement.lang = uiLanguage.startsWith("pt") ? "pt-BR" : "en";
    document.title = t("extName");

    for (const element of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
        const key = element.dataset.i18n;

        if (key) {
            element.textContent = t(key);
        }
    }

    for (const element of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-title]"))) {
        const key = element.dataset.i18nTitle;

        if (key) {
            element.title = t(key);
        }
    }
}

/**
 * Updates the status card and highlights the chip of the current site.
 */
function renderStatus(status: PopupStatus): void {
    const siteLabel = status.site?.label ?? t("popupSiteUnknown");
    const host = status.host ?? t("popupSiteUnknown");
    let badgeKey: string;
    let title: string;
    let descriptionKey: string;

    if (status.state === "active") {
        badgeKey = "popupStatusActiveBadge";
        title = t("popupStatusActiveTitle", siteLabel);
        descriptionKey = "popupStatusActiveDescription";
    } else if (status.state === "setup") {
        badgeKey = "popupStatusSetupBadge";
        title = t("popupStatusSetupTitle", siteLabel);
        descriptionKey = "popupStatusSetupDescription";
    } else {
        badgeKey = "popupStatusUnsupportedBadge";
        title = t("popupStatusUnsupportedTitle");
        descriptionKey = "popupStatusUnsupportedDescription";
    }

    if (statusCard) {
        statusCard.dataset.state = status.state;
    }

    if (statusBadge) {
        statusBadge.textContent = t(badgeKey);
    }

    if (statusTitle) {
        statusTitle.textContent = title;
    }

    if (statusDescription) {
        statusDescription.textContent = t(descriptionKey);
    }

    if (statusSite && statusHost) {
        statusSite.hidden = !status.host;
        statusHost.textContent = host;
    }
}

/**
 * Opens the full settings page in a browser tab.
 */
function openOptionsPage(): void {
    if (isExtensionContextValid()) {
        void openExtensionOptionsPage().catch(() => {
            void tabs.create({ url: getExtensionUrl("options.html") });
        });
        return;
    }

    void tabs.create({ url: getExtensionUrl("options.html") });
}
