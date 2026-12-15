import { describe, expect, it } from "vitest";
import { injectXContent } from "../src/platforms/x/content/InjectButton";

const POST = `
<article data-testid="tweet">
  <a href="/someone/status/1234567890">1 h</a>
  <div data-testid="tweetText">hello</div>
  <div role="group" aria-label="1 resposta, 2 reposts, 3 gostos">
    <div><button data-testid="reply" aria-label="Responder"></button></div>
    <div><button data-testid="retweet" aria-label="Repost"></button></div>
    <div><button data-testid="like" aria-label="Curtir"></button></div>
    <div><button data-testid="bookmark" aria-label="Salvar"></button></div>
    <div><button data-testid="share" aria-label="Compartilhar Post"></button></div>
  </div>
</article>`;

describe("injectXContent after X recycles timeline nodes", () => {
    it("re-injects the button when the slot was removed but the injected markers remain", () => {
        document.body.innerHTML = POST;

        injectXContent(document);

        const firstSlot = document.querySelector(".x2tg-send-button-slot");
        expect(firstSlot).not.toBeNull();

        // X re-renders the recycled cell's children, dropping our slot while the
        // article/action-bar markers survive on the reused nodes.
        firstSlot?.remove();

        injectXContent(document);

        expect(document.querySelectorAll(".x2tg-send-button-slot")).toHaveLength(1);
        expect(document.querySelector(".x2tg-send-button--x")).not.toBeNull();
    });

    it("does not duplicate the button on repeated scans", () => {
        document.body.innerHTML = POST;

        injectXContent(document);
        injectXContent(document);

        expect(document.querySelectorAll(".x2tg-send-button-slot")).toHaveLength(1);
    });
});
