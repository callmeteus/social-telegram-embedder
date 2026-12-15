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

const SAVED_HISTORY_POST = `
<li><div role="article" data-href="/sweatysabel/status/2132319220524617790">
  <article role="none">
    <a href="/sweatysabel/status/2132319220524617790">5 h</a>
    <div class="whitespace-pre-wrap"><span>bleh :3</span></div>
    <div role="group" aria-label="10 respostas, 1116 Retweets, 11152 gostos, 3117 itens salvos">
      <div data-engagement-action="reply"><button aria-label="10 Respostas. Responder"></button></div>
      <div data-engagement-action="retweet"><button aria-label="Repost"></button></div>
      <div data-engagement-action="like"><button aria-label="Curtir"></button></div>
      <div><span data-engagement-action="bookmark"><button aria-label="Remover item salvo"></button></span><button data-engagement-action="share" aria-label="Compartilhar"></button></div>
    </div>
  </article>
</div></li>`;

describe("injectXContent after X recycles timeline nodes", () => {
    it("injects into the trimmed saved-items bar (no share button, action wrappers are divs)", () => {
        document.body.innerHTML = SAVED_HISTORY_POST;

        injectXContent(document);

        expect(document.querySelectorAll(".x2tg-send-button-slot")).toHaveLength(1);
        expect(document.querySelector(".x2tg-send-button--x")).not.toBeNull();
    });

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
