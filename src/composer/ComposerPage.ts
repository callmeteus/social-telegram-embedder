import { ChannelsStep } from "./ChannelsStep";
import { createContentStep } from "./ContentStep";
import { createReviewStep } from "./ReviewStep";
import { createModel, sharedContent, buildTargets, type DialogsByAccount, type ComposerModel } from "./ComposerModel";
import { networkIcon } from "./ChannelIcons";
import { DialogsConnection } from "../content/ui/picker/DialogsConnection";
import { getUiLanguage, t } from "../core/i18n/I18n";
import { sendRuntimeMessage } from "../core/extension/ExtensionContext";
import { getExtensionUrl, getExtensionVersion, runtime } from "../core/extension/BrowserApi";
import { getAccountConnections } from "../core/storage/Connections";
import { loadConfig } from "../core/storage/Storage";
import { isSendPostAccepted, RuntimeMessageType } from "../core/types";import type { ExtensionConfig } from "../core/types/Config";
import { createDefaultExtensionConfig } from "../core/types/Config";
import { ContentMessageType, type ContentMessage } from "../core/network/SendProgress";
import { PublishChannelId, PublishOutcomeState, type PublishTarget } from "../core/types/Publish";
import { SocialNetworkId } from "../core/types/SocialNetwork";
import type { SendPostResult } from "../core/types/Results";
import { channelBlocked } from "./ComposerModel";

type Step = 1 | 2 | 3;

const root = document.getElementById("composer-root") as HTMLElement;
const helmet = document.querySelector<HTMLElement>("#composer-subtitle");

let config: ExtensionConfig | null = null;
let model: ComposerModel | null = null;
let channelsStep: ChannelsStep | null = null;
let step: Step = 1;
let requestId: string | null = null;

void init();

/**
 * Shows a visible failure when the module or the first render breaks.
 */
window.addEventListener("error", (event) => {
    if (root.childElementCount === 0 || root.querySelector(".composer-loading")) {
        renderFatal(event.error ?? event.message);
    }
});

window.addEventListener("unhandledrejection", (event) => {
    if (root.childElementCount === 0 || root.querySelector(".composer-loading")) {
        renderFatal(event.reason);
    }
});

setTimeout(() => {
    if (root.querySelector(".composer-loading")) {
        renderFatal(new Error("The composer did not finish loading."));
    }
}, 20_000);

async function init(): Promise<void> {
    console.debug("[composer] init start");

    try {
        applyStaticI18n();
        setLoading(t("composerLoadingSettings"));
        config = await withTimeout(loadConfig(), 5_000, () => createDefaultExtensionConfig(), "settings");
        console.debug("[composer] config loaded: %d channels, %d profiles", config.channels.length, config.socialProfiles.length);

        if (config.socialProfiles.length === 0 && config.channels.length === 0 && getAccountConnections(config).length === 0) {
            renderEmpty();
            return;
        }

        let dialogs: DialogsByAccount[] = [];

        if (getAccountConnections(config).length > 0) {
            setLoading(t("composerLoadingChats"));
            dialogs = await withTimeout(loadDialogs(config), 6_000, () => [], "dialogs") ?? [];
        }

        console.debug("[composer] dialogs loaded: %d accounts", dialogs.length);
        setLoading(t("composerBuilding"));
        model = createModel(config, dialogs, "");
        renderShell();
        renderStep();
        listenForResults();
        console.debug("[composer] rendered");
    } catch (err) {
        renderFatal(err);
    }
}

/**
 * Updates the loading line so a stuck step is visible.
 */
function setLoading(text: string): void {
    const line = root.querySelector<HTMLElement>(".composer-loading");

    if (line) {
        line.textContent = text;
    }
}

/**
 * Resolves a promise with a fallback when it takes too long.
 */
async function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    fallback: () => T,
    label: string
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<T>((resolve) => {
        timer = setTimeout(() => {
            console.warn("[composer] %s timed out after %dms, using fallback", label, timeoutMs);
            resolve(fallback());
        }, timeoutMs);
    });

    try {
        return await Promise.race([promise, timeout]);
    } finally {
        if (timer) {
            clearTimeout(timer);
        }
    }
}

/**
 * Renders a readable failure instead of a blank page.
 */
function renderFatal(err: unknown): void {
    const card = document.createElement("section");
    const title = document.createElement("h2");
    const message = document.createElement("pre");
    const reload = document.createElement("button");

    card.className = "composer-empty";
    title.textContent = "Composer error";
    message.textContent = `${t("popupVersion", getExtensionVersion())}\n${err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err)}`;
    message.className = "composer-empty__error";
    reload.type = "button";
    reload.className = "btn btn--primary";
    reload.textContent = "Reload";
    reload.addEventListener("click", () => window.location.reload());
    card.append(title, message, reload);
    root.replaceChildren(card);
}

function applyStaticI18n(): void {
    const language = getUiLanguage();

    document.documentElement.lang = language.startsWith("pt") ? "pt-BR" : "en";

    for (const element of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
        const key = element.dataset.i18n;

        if (key) {
            element.textContent = t(key);
        }
    }

    if (helmet) {
        helmet.textContent = t("composerSubtitle");
    }
}

/**
 * Collects the account dialogs, with a short timeout so the page opens fast.
 */
async function loadDialogs(current: ExtensionConfig): Promise<DialogsByAccount[]> {
    const accounts = getAccountConnections(current);

    if (accounts.length === 0) {
        return [];
    }

    return new Promise((resolve) => {
        const result: DialogsByAccount[] = [];
        const completed = new Set<string>();
        let settled = 0;

        const complete = (connectionId: string): void => {
            if (completed.has(connectionId)) {
                return;
            }

            completed.add(connectionId);
            settled += 1;

            if (settled >= accounts.length) {
                resolve(result);
            }
        };

        for (const account of accounts) {
            let connection: DialogsConnection;
            const done = (entries: DialogsByAccount["entries"], finished: boolean): void => {
                const existing = result.find((entry) => entry.connectionId === account.id);

                if (existing) {
                    existing.entries = entries;
                } else {
                    result.push({ connectionId: account.id, entries });
                }

                if (finished) {
                    connection.close();
                    complete(account.id);
                }
            };

            connection = new DialogsConnection(account.id, {
                onSession: () => undefined,
                onDialogs: done,
                onFolders: () => undefined,
                onSearchResults: () => undefined,
                onAvatar: () => undefined
            });

            setTimeout(() => {
                connection.close();
                complete(account.id);
            }, 2500);
        }
    });
}

function renderShell(): void {
    root.replaceChildren();

    const header = document.createElement("header");
    const title = document.createElement("h1");
    const beta = document.createElement("span");
    const titleRow = document.createElement("div");
    const subtitle = document.createElement("p");
    const settings = document.createElement("a");
    const chips = document.createElement("div");

    header.className = "composer-header";
    title.className = "composer-header__title";
    title.textContent = t("composerTitle");
    beta.className = "composer-beta";
    beta.textContent = t("betaTag");
    titleRow.className = "composer-header__title-row";
    titleRow.append(title, beta);
    subtitle.id = "composer-subtitle";
    subtitle.className = "composer-header__subtitle";
    subtitle.textContent = t("composerSubtitle");
    settings.className = "composer-header__settings";
    settings.href = getExtensionUrl("options.html");
    settings.textContent = t("popupOpenSettings");
    chips.className = "composer-header__chips";
    chips.append(...renderNetworkChips());

    const brand = document.createElement("div");
    const version = document.createElement("span");

    brand.className = "composer-header__brand";
    version.className = "composer-header__version";
    version.textContent = t("popupVersion", getExtensionVersion());
    brand.append(titleRow, subtitle, version);

    const actions = document.createElement("div");

    actions.className = "composer-header__actions";
    actions.append(chips, settings);
    header.append(brand, actions);

    root.append(header, renderStepper(), document.createElement("div"));
    root.lastElementChild?.setAttribute("id", "composer-step");
    root.appendChild(renderFooter());
}

function renderNetworkChips(): HTMLElement[] {
    const networks = new Set<SocialNetworkId>();

    for (const profile of config?.socialProfiles ?? []) {
        networks.add(profile.network);
    }

    if ((config?.channels.length ?? 0) > 0 || (config ? getAccountConnections(config).length > 0 : false)) {
        networks.add(SocialNetworkId.TELEGRAM);
    }

    return Array.from(networks).map((network) => {
        const chip = document.createElement("span");

        chip.className = `composer-chip composer-chip--${network}`;
        chip.append(networkIcon(network, 13));
        chip.appendChild(document.createTextNode(networkLabel(network)));
        return chip;
    });
}

function renderStepper(): HTMLElement {
    const nav = document.createElement("nav");
    const labels = [t("composerStepContent"), t("composerStepChannels"), t("composerStepReview")];

    nav.className = "composer-steps";

    labels.forEach((label, index) => {
        const item = document.createElement("button");
        const number = document.createElement("span");

        item.type = "button";
        item.className = "composer-step";
        item.dataset.state = index + 1 === step ? "active" : index + 1 < step ? "done" : "pending";
        number.className = "composer-step__number";
        number.textContent = index + 1 < step ? "✓" : String(index + 1);
        item.append(number, document.createTextNode(label));
        item.addEventListener("click", () => {
            if (index + 1 <= step || index + 1 === step - 1) {
                step = (index + 1) as Step;
                renderShell();
                renderStep();
            }
        });
        nav.appendChild(item);

        if (index < labels.length - 1) {
            const line = document.createElement("span");

            line.className = "composer-steps__line";
            nav.appendChild(line);
        }
    });

    return nav;
}

function renderFooter(): HTMLElement {
    const footer = document.createElement("footer");
    const summary = document.createElement("div");
    const actions = document.createElement("div");
    const back = document.createElement("button");
    const next = document.createElement("button");

    footer.className = "composer-dock";
    summary.className = "composer-dock__summary";
    actions.className = "composer-dock__actions";
    back.type = "button";
    back.className = "btn btn--secondary";
    back.textContent = t("composerBack");
    back.hidden = step === 1;
    back.addEventListener("click", () => {
        step = (step - 1) as Step;
        renderShell();
        renderStep();
    });
    next.type = "button";
    next.className = "btn btn--primary";
    next.textContent = step === 3 ? t("composerPublish") : t("composerNext");
    next.addEventListener("click", () => {
        if (step < 3) {
            step = (step + 1) as Step;
            renderShell();
            renderStep();
        } else {
            void publish();
        }
    });

    const visible = channelsStep?.visibleChannels ?? model?.activeChannels ?? [];
    const targets = model ? buildTargets(model, visible) : [];
    const blocked = model ? visible.some((channelId) => (model as ComposerModel).drafts[channelId].selected.length > 0 && hasErrorHint(model as ComposerModel, channelId)) : false;

    summary.textContent = t("composerDockSummary", [String(targets.length), String(visible.length)]);
    next.disabled = targetCountZero(targets) || blocked;
    actions.append(back, next);
    footer.append(summary, actions);
    return footer;
}

function hasErrorHint(current: ComposerModel, channelId: PublishChannelId): boolean {
    return channelBlocked(current, channelId);
}

function targetCountZero(targets: PublishTarget[]): boolean {
    return targets.length === 0;
}

function renderStep(): void {
    const container = document.getElementById("composer-step");

    if (!container || !model) {
        return;
    }

    if (step === 1) {
        container.replaceChildren(createContentStep(model, { onChange: () => refreshFooter() }));
        return;
    }

    if (step === 2) {
        channelsStep = new ChannelsStep(model, { onChange: () => refreshFooter() });
        container.replaceChildren(channelsStep.element);
        return;
    }

    const visible = channelsStep?.visibleChannels ?? model.activeChannels;
    const review = createReviewStep(model, visible);

    container.replaceChildren(review.element);
    refreshFooter(review.blocked);
}

function refreshFooter(blocked = false): void {
    const footer = document.querySelector<HTMLElement>(".composer-dock");

    if (!footer || !model) {
        return;
    }

    const visible = channelsStep?.visibleChannels ?? model.activeChannels;
    const targets = buildTargets(model, visible);
    const summary = footer.querySelector<HTMLElement>(".composer-dock__summary");
    const next = footer.querySelector<HTMLButtonElement>(".btn--primary");

    if (summary) {
        summary.textContent = t("composerDockSummary", [String(targets.length), String(visible.length)]);
    }

    if (next) {
        next.disabled = targets.length === 0 || blocked;
    }
}

async function publish(): Promise<void> {
    if (!model) {
        return;
    }

    const visible = channelsStep?.visibleChannels ?? model.activeChannels;
    const targets = buildTargets(model, visible);

    if (targets.length === 0) {
        return;
    }

    requestId = crypto.randomUUID();

    const response = await sendRuntimeMessage<{ accepted?: boolean; error?: string }>({
        type: RuntimeMessageType.PUBLISH_CROSSPOST,
        requestId,
        content: sharedContent(model),
        targets
    });

    if (!response?.accepted) {
        showStatus(response?.error ?? t("composerErrorPublish"), true);
        requestId = null;
        return;
    }

    showStatus(t("composerPublishing"), false);
}

function listenForResults(): void {
    runtime.onMessage.addListener((message: ContentMessage) => {
        if (message.type === ContentMessageType.SEND_PROGRESS && requestId && message.requestId === requestId) {
            showStatus(message.message, false);
            return;
        }

        if (message.type === ContentMessageType.SEND_POST_DONE && requestId && message.requestId === requestId) {
            requestId = null;
            renderResult(message.result);
        }
    });
}

function showStatus(text: string, isError: boolean): void {
    const footer = document.querySelector<HTMLElement>(".composer-dock");
    let status = footer?.querySelector<HTMLElement>(".composer-dock__status");

    if (!footer) {
        return;
    }

    if (!status) {
        status = document.createElement("p");
        status.className = "composer-dock__status";
        footer.appendChild(status);
    }

    status.textContent = text;
    status.dataset.error = String(isError);
}

function renderResult(result: SendPostResult): void {
    const container = document.getElementById("composer-step");

    if (!container) {
        return;
    }

    const card = document.createElement("section");
    const title = document.createElement("h2");

    card.className = "result-card";
    title.textContent = result.ok ? t("composerResultOk") : t("composerResultPartial");
    card.appendChild(title);

    for (const outcome of result.outcomes ?? []) {
        const row = document.createElement("div");
        const label = document.createElement("span");
        const state = document.createElement("span");

        row.className = "result-row";
        label.textContent = outcome.label;
        state.className = "result-row__state";
        state.dataset.ok = String(outcome.ok);
        state.textContent = outcome.ok
            ? outcome.state === PublishOutcomeState.PREFILLED
                ? t("composerResultPrefilled")
                : t("composerResultPublished")
            : outcome.error ?? t("sendFailed");
        row.append(label, state);
        card.appendChild(row);
    }

    container.replaceChildren(card);
}

function renderEmpty(): void {
    const empty = document.createElement("section");
    const title = document.createElement("h2");
    const text = document.createElement("p");
    const link = document.createElement("a");

    empty.className = "composer-empty";
    title.textContent = t("composerEmptyTitle");
    text.textContent = t("composerEmptyText");
    link.href = getExtensionUrl("options.html");
    link.className = "btn btn--primary";
    link.textContent = t("popupOpenSettings");
    empty.append(title, text, link);
    root.replaceChildren(empty);
}

function networkLabel(network: SocialNetworkId): string {
    if (network === SocialNetworkId.TELEGRAM) {
        return "Telegram";
    }

    if (network === SocialNetworkId.X) {
        return "X";
    }

    if (network === SocialNetworkId.FACEBOOK) {
        return "Facebook";
    }

    return "Instagram";
}
