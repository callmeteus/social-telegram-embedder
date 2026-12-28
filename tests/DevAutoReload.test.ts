import { describe, expect, it } from "vitest";
import {
    decideDevAutoReloadAction,
    parseDevAutoReloadMessage
} from "../src/background/DevAutoReload";

describe("DevAutoReload", () => {
    it("parses valid build tokens", () => {
        expect(parseDevAutoReloadMessage({ session: "abc", build: 2 })).toEqual({
            session: "abc",
            build: 2
        });
        expect(parseDevAutoReloadMessage('{"session":"abc","build":3}')).toEqual({
            session: "abc",
            build: 3
        });
    });

    it("rejects malformed build tokens", () => {
        expect(parseDevAutoReloadMessage(null)).toBeNull();
        expect(parseDevAutoReloadMessage("keepalive")).toBeNull();
        expect(parseDevAutoReloadMessage("{bad json")).toBeNull();
        expect(parseDevAutoReloadMessage({ session: "", build: 1 })).toBeNull();
        expect(parseDevAutoReloadMessage({ session: "abc", build: -1 })).toBeNull();
        expect(parseDevAutoReloadMessage({ session: "abc", build: 1.5 })).toBeNull();
    });

    it("adopts the first token without reloading", () => {
        expect(decideDevAutoReloadAction(undefined, { session: "abc", build: 1 })).toBe("adopt");
    });

    it("adopts a new server session without reloading", () => {
        expect(decideDevAutoReloadAction(
            { session: "abc", build: 4 },
            { session: "def", build: 1 }
        )).toBe("adopt");
    });

    it("reloads when the same session reports a newer build", () => {
        expect(decideDevAutoReloadAction(
            { session: "abc", build: 4 },
            { session: "abc", build: 5 }
        )).toBe("reload");
    });

    it("ignores duplicate or older builds", () => {
        expect(decideDevAutoReloadAction(
            { session: "abc", build: 4 },
            { session: "abc", build: 4 }
        )).toBe("ignore");
        expect(decideDevAutoReloadAction(
            { session: "abc", build: 4 },
            { session: "abc", build: 3 }
        )).toBe("ignore");
    });
});
