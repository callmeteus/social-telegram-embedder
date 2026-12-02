import { browserApi, getExtensionUrl, runtime, scripting, tabs } from "../core/extension/BrowserApi";
import { validateSendPostRequest } from "./handlers/SendPostHandler";
import { validatePublishRequest } from "./handlers/PublishCrossPostHandler";
import { startPublishJob, startSendJob } from "./SendJobRunner";
import { routeTelegramUserPort, telegramUserSessions } from "./telegram-user";
import { recoverTelegramAccountConnections } from "./telegram-user/AccountRecovery";
import { createDestinationSender } from "../core/destinations";
import { t } from "../core/i18n/I18n";
import { findBotConnection } from "../core/storage/Connections";
import { findChannelById, loadConfig } from "../core/storage/Storage";
import { fetchBotChatPhoto } from "../core/telegram/ChatPhoto";
import { TelegramClient } from "../core/telegram/TelegramClient";
import {
    DestinationProvider,
    DestinationRefType,
    RuntimeMessageType,
    type ChannelPhotoResponse,
    type DiscoverChannelsResponse,
    type RuntimeMessage,
    type SendPostAccepted,
    type SendResult
} from "../core/types";

/**
 * Upgrades the stored config right after an extension update, before any page asks for it.
 */
runtime.onInstalled.addListener((details) => {
    if (details.reason !== runtime.OnInstalledReason.UPDATE) {
        return;
    }

    loadConfig().catch((err: unknown) => {
        console.error("[storage] config migration on update failed: %O", err);
    });
    void recoverTelegramAccountConnections();
});

/**
 * Long-lived connections from the options page (account login) and the destination picker (dialogs).
 * Only extension pages and our own content scripts can connect; login only from extension pages.
 */
runtime.onConnect.addListener((port) => {
    routeTelegramUserPort(port, telegramUserSessions, runtime.id);
});

void recoverTelegramAccountConnections();

/**
 * Developer shortcut that reloads the unpacked extension without the extensions page.
 */
browserApi.commands.onCommand.addListener((command) => {
    if (command === "reload-extension") {
        console.debug("[dev] reloading the extension from the keyboard command");
        runtime.reload();
    }
});

/**
 * Opens the composer tab, reusing one that is already open.
 */
browserApi.action.onClicked.addListener(() => {
    void openComposerTab();
});

async function openComposerTab(): Promise<void> {
    const url = getExtensionUrl("composer.html");

    try {
        const openTabs = await tabs.query({});
        const existing = openTabs.find((tab) => tab.url?.startsWith(url));

        if (existing?.id !== undefined) {
            await tabs.update(existing.id, { active: true });
            return;
        }

        await tabs.create({ url });
    } catch (err) {
        console.debug("[composer] could not open the tab: %O", err);
    }
}

/**
 * Handles runtime messages from content script and options page.
 * SEND_POST is answered right away (the job runs in the worker) so the tab can close.
 */
runtime.onMessage.addListener((
    message: RuntimeMessage,
    sender,
    sendResponse
) => {
    if (message.type === RuntimeMessageType.INJECT_INSTAGRAM_VIDEO_MAP) {
        if (sender.tab?.id !== undefined) {
            scripting.executeScript({
                target: { tabId: sender.tab.id },
                world: "MAIN",
                files: ["instagram-video-map.js"],
                injectImmediately: true
            }).catch((err: unknown) => {
                console.debug("[background] Instagram video map injection failed: %O", err);
            });
        }

        sendResponse({ ok: true });
        return false;
    }

    if (message.type === RuntimeMessageType.SEND_POST) {
        const invalid = validateSendPostRequest(message);

        if (invalid) {
            sendResponse({ ok: false, error: invalid } satisfies SendResult);
            return false;
        }

        startSendJob(message, sender);
        sendResponse({ accepted: true, requestId: message.requestId } satisfies SendPostAccepted);
        return false;
    }

    if (message.type === RuntimeMessageType.PUBLISH_CROSSPOST) {
        const invalid = validatePublishRequest(message);

        if (invalid) {
            sendResponse({ ok: false, error: invalid } satisfies SendResult);
            return false;
        }

        startPublishJob(message, sender);
        sendResponse({ accepted: true, requestId: message.requestId } satisfies SendPostAccepted);
        return false;
    }

    handleMessage(message)
        .then(sendResponse)
        .catch((err: unknown) => {
            console.error("[background] message %s failed: %O", (message as { type?: string })?.type, err);
            sendResponse({
                ok: false,
                error: err instanceof Error ? err.message : t("errorInternal")
            } satisfies SendResult);
        });

    return true;
});

async function handleMessage(
    message: RuntimeMessage
): Promise<SendResult | DiscoverChannelsResponse | ChannelPhotoResponse> {
    const config = await loadConfig();

    if (message.type === RuntimeMessageType.GET_CHANNEL_PHOTO) {
        const channel = findChannelById(config, message.channelId);
        const bot = channel?.provider === DestinationProvider.TELEGRAM ? findBotConnection(config, channel.connectionId) : undefined;

        if (channel?.provider !== DestinationProvider.TELEGRAM || !bot?.botToken) {
            return { dataUrl: null };
        }

        return { dataUrl: await loadChannelPhoto(bot.botToken, channel.chatId) };
    }

    if (message.type === RuntimeMessageType.GET_BOT_INFO || message.type === RuntimeMessageType.DISCOVER_CHANNELS) {
        const bot = findBotConnection(config, message.connectionId);

        if (!bot?.botToken) {
            return { ok: false, error: t("optionsEnterBotToken") };
        }

        const client = new TelegramClient(bot.botToken);

        return message.type === RuntimeMessageType.GET_BOT_INFO ? client.getMe() : client.discoverChannels();
    }

    if (message.type === RuntimeMessageType.TEST_CHANNEL) {
        const channel = findChannelById(config, message.channelId);

        if (!channel) {
            return { ok: false, error: t("errorChannelNotFound") };
        }

        const destination = createDestinationSender(config, { type: DestinationRefType.CHANNEL, channelId: channel.id });

        if (!destination) {
            return { ok: false, error: t("errorDestinationNotSupported") };
        }

        return destination.sendTestMessage();
    }

    return {
        ok: false,
        error: t("errorUnsupportedMessageType", String((message as { type?: string }).type ?? ""))
    };
}

/**
 * Bot channel photos, cached for the worker lifetime (keyed by bot token and chat id).
 */
const channelPhotoCache = new Map<string, Promise<string | null>>();

function loadChannelPhoto(botToken: string, chatId: string): Promise<string | null> {
    const key = `${botToken}\n${chatId}`;
    let pending = channelPhotoCache.get(key);

    if (!pending) {
        pending = fetchBotChatPhoto(botToken, chatId);
        channelPhotoCache.set(key, pending);
    }

    return pending;
}
