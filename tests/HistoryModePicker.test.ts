import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDestinationPicker, showDestinationPicker } from "../src/content/ui/picker";
import {
    createDefaultExtensionConfig,
    DestinationProvider,
    SendConnectionType,
    type ExtensionConfig
} from "../src/core/types/Config";

function configWithChannel(): ExtensionConfig {
    const config = createDefaultExtensionConfig();

    config.connections = [{ id: "bot", type: SendConnectionType.TELEGRAM_BOT, botToken: "1:a", username: "news_bot" }];
    config.channels = [{
        id: "c1",
        label: "Canal A",
        provider: DestinationProvider.TELEGRAM,
        chatId: "-1001",
        connectionId: "bot"
    }];

    return config;
}

describe("destination picker in channel-only mode", () => {
    afterEach(() => closeDestinationPicker());

    it("hides the caption editor and uses the mode title and confirm label", () => {
        showDestinationPicker({
            config: configWithChannel(),
            hideCaption: true,
            title: "Choose the channel",
            sendLabel: "Start",
            initialCaptionHtml: "<b>texto</b>",
            onSend: vi.fn()
        });

        expect(document.querySelector(".x2tg-caption")).toBeNull();
        expect(document.querySelector(".x2tg-picker__title")?.textContent).toBe("Choose the channel");
        expect(document.querySelector(".x2tg-picker__send")?.textContent).toBe("Start");
        expect(document.querySelector(".x2tg-picker")?.classList.contains("x2tg-picker--with-caption")).toBe(false);
    });

    it("sends the picked channel with an empty caption", () => {
        const onSend = vi.fn();

        showDestinationPicker({ config: configWithChannel(), hideCaption: true, onSend });

        (document.querySelector(".x2tg-picker__item") as HTMLElement).click();
        expect(document.querySelector(".x2tg-picker__send")?.textContent).toBe("Send (1)");

        (document.querySelector(".x2tg-picker__send") as HTMLButtonElement).click();

        expect(onSend).toHaveBeenCalledWith(
            [expect.objectContaining({ label: "Canal A" })],
            "",
            false,
            false
        );
    });
});
