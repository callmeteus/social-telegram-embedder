import { getBotConnections, getAccountConnections } from "../storage/Connections";
import type { ExtensionConfig } from "../types/Config";

/** Non-secret facts shown in the UI so users can report issues accurately. */
export interface ExtensionDiagnostics {
    version: string;
    credentialsConfigured: boolean;
    accountConnected: boolean;
    botCount: number;
    channelCount: number;
}

/** Inputs needed to build the diagnostics summary. */
export interface ExtensionDiagnosticsInput {
    version: string;
    credentialsConfigured: boolean;
    config: ExtensionConfig;
}

/** One row of the diagnostics panel, with i18n keys instead of raw copy. */
export interface DiagnosticRow {
    labelKey: string;
    valueKey?: string;
    value?: string;
}

/**
 * Builds a redacted summary of the extension state. Never include tokens, hashes,
 * IDs, names or any other credential material in this structure.
 */
export function buildExtensionDiagnostics(input: ExtensionDiagnosticsInput): ExtensionDiagnostics {
    const { config } = input;

    return {
        version: input.version,
        credentialsConfigured: input.credentialsConfigured,
        accountConnected: getAccountConnections(config).length > 0,
        botCount: getBotConnections(config).length,
        channelCount: config.channels.length
    };
}

/**
 * Converts a diagnostics summary into display rows. Booleans become localized
 * Yes/No keys; counts stay as plain numbers and the version is copied verbatim.
 */
export function toDiagnosticRows(diagnostics: ExtensionDiagnostics): DiagnosticRow[] {
    return [
        { labelKey: "diagnosticsVersion", value: diagnostics.version },
        { labelKey: "diagnosticsCredentials", valueKey: diagnostics.credentialsConfigured ? "diagnosticsYes" : "diagnosticsNo" },
        { labelKey: "diagnosticsAccount", valueKey: diagnostics.accountConnected ? "diagnosticsYes" : "diagnosticsNo" },
        { labelKey: "diagnosticsBots", value: String(diagnostics.botCount) },
        { labelKey: "diagnosticsChannels", value: String(diagnostics.channelCount) }
    ];
}
