import { describe, expect, it } from "vitest";
import {
    buildExtensionDiagnostics,
    toDiagnosticRows
} from "../src/core/diagnostics/ExtensionDiagnostics";
import {
    createDefaultExtensionConfig,
    DestinationProvider,
    SendConnectionType
} from "../src/core/types/Config";

describe("buildExtensionDiagnostics", () => {
    it("summarizes state without exposing credential values", () => {
        const config = createDefaultExtensionConfig();

        config.connections = [{
            id: "account",
            type: SendConnectionType.TELEGRAM_ACCOUNT,
            displayName: "Private name",
            accountId: 42
        }, {
            id: "bot",
            type: SendConnectionType.TELEGRAM_BOT,
            botToken: "secret-token",
            username: "private_bot"
        }];
        config.channels = [{
            id: "channel",
            label: "Private label",
            provider: DestinationProvider.TELEGRAM,
            chatId: "-100secret",
            connectionId: "bot"
        }];

        const diagnostics = buildExtensionDiagnostics({
            version: "1.5.2",
            credentialsConfigured: true,
            config
        });

        expect(diagnostics).toEqual({
            version: "1.5.2",
            credentialsConfigured: true,
            accountConnected: true,
            botCount: 1,
            channelCount: 1
        });
        expect(JSON.stringify(diagnostics)).not.toContain("secret-token");
        expect(JSON.stringify(diagnostics)).not.toContain("Private name");
        expect(JSON.stringify(diagnostics)).not.toContain("-100secret");
    });

    it("reports zero counts for an empty config", () => {
        const diagnostics = buildExtensionDiagnostics({
            version: "unknown",
            credentialsConfigured: false,
            config: createDefaultExtensionConfig()
        });

        expect(diagnostics).toEqual({
            version: "unknown",
            credentialsConfigured: false,
            accountConnected: false,
            botCount: 0,
            channelCount: 0
        });
    });
});

describe("toDiagnosticRows", () => {
    it("turns booleans into localized Yes/No keys and keeps countable values", () => {
        const diagnostics = buildExtensionDiagnostics({
            version: "2.0.0",
            credentialsConfigured: false,
            config: createDefaultExtensionConfig()
        });

        expect(toDiagnosticRows(diagnostics)).toEqual([
            { labelKey: "diagnosticsVersion", value: "2.0.0" },
            { labelKey: "diagnosticsCredentials", valueKey: "diagnosticsNo" },
            { labelKey: "diagnosticsAccount", valueKey: "diagnosticsNo" },
            { labelKey: "diagnosticsBots", value: "0" },
            { labelKey: "diagnosticsChannels", value: "0" }
        ]);
    });
});
