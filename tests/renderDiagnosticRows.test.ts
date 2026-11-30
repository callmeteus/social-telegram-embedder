import { describe, expect, it } from "vitest";
import { renderDiagnosticRows } from "../src/core/diagnostics/renderDiagnosticRows";

describe("renderDiagnosticRows", () => {
    it("renders one localized label/value row per diagnostic fact", () => {
        const container = document.createElement("div");

        renderDiagnosticRows(container, [
            { labelKey: "diagnosticsVersion", value: "1.5.2" },
            { labelKey: "diagnosticsCredentials", valueKey: "diagnosticsYes" }
        ]);

        const rows = container.querySelectorAll(".diagnostic-row");

        expect(rows).toHaveLength(2);
        expect(rows[0]?.querySelector(".diagnostic-row__label")?.textContent).toBe("Version");
        expect(rows[0]?.querySelector(".diagnostic-row__value")?.textContent).toBe("1.5.2");
        expect(rows[1]?.querySelector(".diagnostic-row__value")?.textContent).toBe("Yes");
    });

    it("replaces previous rows on a second render", () => {
        const container = document.createElement("div");

        renderDiagnosticRows(container, [{ labelKey: "diagnosticsVersion", value: "1" }]);
        renderDiagnosticRows(container, [{ labelKey: "diagnosticsVersion", value: "2" }]);

        expect(container.querySelectorAll(".diagnostic-row")).toHaveLength(1);
        expect(container.querySelector(".diagnostic-row__value")?.textContent).toBe("2");
    });

    it("accepts a null container without throwing", () => {
        expect(() => renderDiagnosticRows(null, [])).not.toThrow();
    });
});
