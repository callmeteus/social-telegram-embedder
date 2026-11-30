import { describe, expect, it } from "vitest";
import { resolveXSendTarget } from "../src/platforms/x/content/SendTarget";

function makePost(statusId: string, text: string): HTMLElement {
    const article = document.createElement("article");

    article.setAttribute("data-testid", "tweet");
    article.innerHTML = `
        <div data-testid="tweetText">${text}</div>
        <a href="/GIFOOC/status/${statusId}">time</a>
        <div role="group" id="actions-${statusId}">
            <button data-testid="reply"></button>
            <button data-testid="retweet"></button>
        </div>
    `;
    return article;
}

describe("resolveXSendTarget", () => {
    it("reads the post the button is currently inside, not the injection-time URL", () => {
        const first = makePost("111", "Primeiro post");
        const second = makePost("222", "Segundo post");
        const actionBar = second.querySelector('[role="group"]')!;
        const button = document.createElement("button");

        actionBar.append(button);
        document.body.replaceChildren(first, second);

        const target = resolveXSendTarget(button, "https://fixupx.com/GIFOOC/status/111");

        expect(target?.postUrl).toBe("https://fixupx.com/GIFOOC/status/222");
        expect(target?.postRoot).toBe(second);
        expect(target?.actionBar).toBe(actionBar);
    });

    it("falls back to the injected URL when the button is detached", () => {
        const button = document.createElement("button");

        const target = resolveXSendTarget(button, "https://fixupx.com/GIFOOC/status/333");

        expect(target?.postUrl).toBe("https://fixupx.com/GIFOOC/status/333");
        expect(target?.postRoot).toBeNull();
    });
});
