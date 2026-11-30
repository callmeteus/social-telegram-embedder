import { t } from "../i18n/I18n";
import type { DiagnosticRow } from "./ExtensionDiagnostics";

/**
 * Fills a diagnostics container with label/value rows from a list of redacted facts.
 * The container is cleared first so repeated renders stay idempotent.
 */
export function renderDiagnosticRows(container: HTMLElement | null, rows: DiagnosticRow[]): void {
    if (!container) {
        return;
    }

    const fragment = document.createDocumentFragment();

    for (const row of rows) {
        const line = document.createElement("div");
        const label = document.createElement("span");
        const value = document.createElement("span");
        const labelText = t(row.labelKey);

        line.className = "diagnostic-row";
        label.className = "diagnostic-row__label";
        label.textContent = labelText;
        value.className = "diagnostic-row__value";
        value.textContent = row.valueKey ? t(row.valueKey) : row.value ?? "";

        line.append(label, value);
        fragment.append(line);
    }

    container.replaceChildren(fragment);
}
