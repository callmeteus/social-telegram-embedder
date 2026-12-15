import { describe, expect, it } from "vitest";
import { asButton, collectTweetActionBars, findTweetPostRootFromActionBar, X_POST_ARTICLE_SELECTOR } from "../src/platforms/x/content/ActionBar";
import { extractXContentTimelinePhotoUrls } from "../src/platforms/x/content/TimelineMedia";
import { buildXContentArticleSnapshot } from "../src/platforms/x/content/XPostSnapshot";
import { extractTweetUrlFromElement } from "../src/platforms/x/url/FixupxUrl";
import { findPageTitleHost } from "../src/platforms/x/content/history/HistoryReview";

const NEW_DOM = `
<div role="link" tabindex="0" data-href="/Rosebudrat/status/2130722053372395589" class="group/entry cursor-pointer">
  <a aria-hidden="true" href="/Rosebudrat/status/2130722053372395589" tabindex="-1"></a>
  <article>
    <a href="/Rosebudrat"><img alt="@Rosebudrat" src="https://pbs.twimg.com/profile_images/1487654280958029826/L3bjYPig_normal.jpg" /></a>
    <div dir="auto">Rosebudrat</div>
    <span dir="ltr">@Rosebudrat</span>
    <a href="/Rosebudrat/status/2130722053372395589">5 h</a>
    <div class="whitespace-pre-wrap" dir="auto" lang="in"><span>bleh :3</span></div>
    <a href="/Rosebudrat/status/2130722053372395589/photo/1">
      <img alt="Imagem" src="https://pbs.twimg.com/media/HZHYadXWMAAHtVw?format=jpg&name=large" />
    </a>
    <div role="group" aria-label="2 respostas, 29 Retweets, 333 gostos">
      <div data-engagement-action="reply"><button aria-label="2 Respostas. Responder"></button></div>
      <div data-engagement-action="retweet"><button aria-label="29 reposts. Repost"></button></div>
      <div data-engagement-action="like"><button aria-label="333 curtidas. Curtir"></button></div>
      <div><span data-engagement-action="bookmark"><button aria-label="Salvar post"></button></span></div>
      <div><button data-engagement-action="share" aria-label="Compartilhar"></button></div>
    </div>
  </article>
</div>`;

describe("X new DOM layout", () => {
    it("resolves post root, url, caption and photo from the 2026 markup", () => {
        document.body.innerHTML = NEW_DOM;

        const post = document.querySelector(X_POST_ARTICLE_SELECTOR)!;
        expect(post).not.toBeNull();
        expect(extractTweetUrlFromElement(post)).toBe("https://fixupx.com/Rosebudrat/status/2130722053372395589");

        const bars = collectTweetActionBars(document);
        expect(bars.length).toBe(1);
        expect(findTweetPostRootFromActionBar(bars[0])).toBe(post);

        expect(extractXContentTimelinePhotoUrls(post)).toEqual([
            "https://pbs.twimg.com/media/HZHYadXWMAAHtVw.jpg?name=orig"
        ]);

        const snapshot = buildXContentArticleSnapshot(post, extractXContentTimelinePhotoUrls(post));
        expect(snapshot.text).toBe("@<b>Rosebudrat</b>\n\nbleh :3");
        expect(snapshot.media).toEqual([{ kind: "photo", url: "https://pbs.twimg.com/media/HZHYadXWMAAHtVw.jpg?name=orig" }]);
    });
});

describe("history/saved-items layout", () => {
    it("extracts the post URL from the ancestor link container, not only descendants", () => {
        document.body.innerHTML = `
        <div role="link" data-href="/Rosebudrat/status/2130722053372395589">
          <article>
            <div class="whitespace-pre-wrap"><span>bleh :3</span></div>
            <div role="group" aria-label="3 ações">
              <div data-engagement-action="like"><button aria-label="Curtir"></button></div>
              <div><span data-engagement-action="bookmark"><button aria-label="Salvar post"></button></span></div>
              <div><button data-engagement-action="share" aria-label="Compartilhar"></button></div>
            </div>
          </article>
        </div>`;

        const article = document.querySelector("article")!;
        expect(extractTweetUrlFromElement(article)).toBe("https://fixupx.com/Rosebudrat/status/2130722053372395589");
    });

    it("accepts a compact action bar without reply/retweet as a tweet action bar", () => {
        document.body.innerHTML = `
        <div role="link" data-href="/Rosebudrat/status/2130722053372395589">
          <article>
            <div role="group" aria-label="3 ações">
              <div data-engagement-action="like"><button aria-label="Curtir"></button></div>
              <div><span data-engagement-action="bookmark"><button aria-label="Salvar post"></button></span></div>
              <div><button data-engagement-action="share" aria-label="Compartilhar"></button></div>
            </div>
          </article>
        </div>`;

        expect(collectTweetActionBars(document).length).toBe(1);
    });
});

describe("asButton", () => {
    it("resolves a bookmark wrapper span to the real button inside it", () => {
        document.body.innerHTML = `
            <span class="contents" data-engagement-action="bookmark">
              <button aria-label="Remover item salvo" aria-pressed="true"></button>
            </span>`;

        const wrapper = document.querySelector('[data-engagement-action="bookmark"]')!;
        const button = asButton(wrapper);

        expect(button).not.toBeNull();
        expect(button?.tagName).toBe("BUTTON");
        expect(button?.getAttribute("aria-label")).toBe("Remover item salvo");
    });
});

describe("history page title host", () => {
    it("finds the title in the new data-page-header layout", () => {
        document.body.innerHTML = `
            <main>
                <header data-page-header="">
                    <div class="grid">
                        <div><button aria-label="Voltar"></button></div>
                        <h1>História</h1>
                        <div><button aria-label="Buscar Itens Salvos"></button></div>
                    </div>
                </header>
            </main>
        `;

        const host = findPageTitleHost();

        expect(host?.title.textContent).toBe("História");
        expect(host?.container.tagName).toBe("HEADER");
    });

    it("still finds the title in the legacy primaryColumn layout", () => {
        document.body.innerHTML = `
            <div data-testid="primaryColumn">
                <div>
                    <div>
                        <h2 role="heading">História</h2>
                    </div>
                </div>
            </div>
        `;

        const host = findPageTitleHost();

        expect(host?.title.textContent).toBe("História");
    });
});
