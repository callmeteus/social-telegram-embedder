import { describe, expect, it } from "vitest";
import { buildHistorySnapshot, readHistoryCard } from "../src/platforms/x/content/history/HistoryCard";
import { collectHistoryPosts, HistoryReviewQueue } from "../src/platforms/x/content/history/HistoryReviewQueue";

interface TweetFixture {
    statusId: string;
    handle?: string;
    text?: string;
    photoId?: string;
    video?: boolean;
    tracked?: boolean;
}

function tweetArticle(fixture: TweetFixture): HTMLElement {
    const handle = fixture.handle ?? "artista";
    const article = document.createElement("article");

    article.setAttribute("data-testid", "tweet");
    article.innerHTML = `
        <div data-testid="User-Name"><a href="/${handle}">Artista</a></div>
        <div data-testid="tweetText">${fixture.text ?? "Arte nova"}</div>
        <a href="/${handle}/status/${fixture.statusId}">2h</a>
        ${fixture.photoId
            ? `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/${fixture.photoId}.jpg?name=small">${fixture.tracked ? '<div data-testid="placementTracking"></div>' : ""}</div>`
            : ""}
        ${fixture.video ? '<div data-testid="videoComponent"></div>' : ""}
    `;

    return article;
}

describe("readHistoryCard", () => {
    it("captures the post URL, author, body, preview and send photo URLs", () => {
        const card = readHistoryCard(tweetArticle({ statusId: "123", photoId: "abc" }));

        expect(card).toMatchObject({
            url: "https://fixupx.com/artista/status/123",
            author: "@artista",
            body: "Arte nova",
            hasVideo: false,
            hiddenMedia: 0
        });
        expect(card?.previewUrls).toHaveLength(1);
        expect(card?.sendUrls[0]).toContain("pbs.twimg.com/media/abc.jpg");
    });

    it("returns null for a timeline article without a status link", () => {
        const article = document.createElement("article");

        article.setAttribute("data-testid", "tweet");
        article.innerHTML = '<div data-testid="tweetText">Sem link</div>';

        expect(readHistoryCard(article)).toBeNull();
    });

    it("sends a DOM snapshot only when the DOM describes every attachment", () => {
        const photoCard = readHistoryCard(tweetArticle({ statusId: "1", photoId: "a" }));
        const videoCard = readHistoryCard(tweetArticle({ statusId: "2", video: true }));
        const textCard = readHistoryCard(tweetArticle({ statusId: "3" }));
        const overflowCard = readHistoryCard(tweetArticle({ statusId: "4", photoId: "b" }));

        expect(buildHistorySnapshot(photoCard!)?.media).toHaveLength(1);
        expect(buildHistorySnapshot(videoCard!)).toBeUndefined();
        expect(buildHistorySnapshot(textCard!)).toBeUndefined();
        expect(buildHistorySnapshot(overflowCard!)?.media).toHaveLength(1);

        // A truncated media grid cannot be described by the DOM, so the worker resolves it.
        document.body.innerHTML = "";
        const grid = tweetArticle({ statusId: "5", photoId: "c" });

        grid.querySelector("div[data-testid]")!.insertAdjacentHTML("beforeend", "<span>+14</span>");

        const gridCard = readHistoryCard(grid);

        expect(gridCard?.hiddenMedia).toBe(14);
        expect(buildHistorySnapshot(gridCard!)).toBeUndefined();
    });

    it("uses the video poster as the panel preview and lets the API send the video", () => {
        const article = document.createElement("article");

        article.setAttribute("data-testid", "tweet");
        article.innerHTML = `
            <a href="/artista/status/9">2h</a>
            <div data-testid="videoComponent">
                <div data-testid="tweetPhoto">
                    <img src="https://pbs.twimg.com/tweet_video_thumb/xyz.jpg">
                </div>
            </div>
        `;

        const card = readHistoryCard(article)!;

        expect(card.hasVideo).toBe(true);
        expect(card.previewUrls).toEqual(["https://pbs.twimg.com/tweet_video_thumb/xyz.jpg"]);
        expect(card.sendUrls).toHaveLength(0);
        expect(buildHistorySnapshot(card)).toBeUndefined();
    });

    it("builds a snapshot with only the chosen photo when the user picks one", () => {
        const article = document.createElement("article");

        article.setAttribute("data-testid", "tweet");
        article.innerHTML = `
            <a href="/artista/status/10">2h</a>
            <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/aaa.jpg"></div>
            <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/bbb.jpg"></div>
        `;

        const card = readHistoryCard(article)!;

        expect(buildHistorySnapshot(card)?.media).toHaveLength(2);
        expect(buildHistorySnapshot(card, 1)?.media).toEqual([
            { kind: "photo", url: "https://pbs.twimg.com/media/bbb.jpg?name=orig" }
        ]);
    });
});

describe("collectHistoryPosts", () => {
    it("keeps media-tracking markers (videos and GIFs) and skips posts inside a dialog", () => {
        const container = document.createElement("div");
        const video = tweetArticle({ statusId: "10", video: true, photoId: "poster", tracked: true });
        const dialog = document.createElement("div");
        const inDialog = tweetArticle({ statusId: "11" });

        dialog.setAttribute("role", "dialog");
        dialog.appendChild(inDialog);
        container.append(tweetArticle({ statusId: "12" }), video, dialog);

        const posts = collectHistoryPosts(container);

        expect(posts).toHaveLength(2);
        expect(posts[1]).toBe(video);
        expect(posts[0]?.getAttribute("data-testid")).toBe("tweet");
        expect(posts[0]?.querySelector('a[href*="/status/"]')?.getAttribute("href")).toContain("/status/12");
    });
});

describe("HistoryReviewQueue", () => {
    it("queues posts in DOM order, without duplicates", () => {
        const queue = new HistoryReviewQueue();
        const first = tweetArticle({ statusId: "1" });
        const second = tweetArticle({ statusId: "2" });

        expect(queue.add([first, second, first])).toBe(2);
        expect(queue.pendingCount).toBe(2);
        expect(queue.next()?.card.url).toContain("/status/1");
        expect(queue.next()?.card.url).toContain("/status/2");
        expect(queue.next()).toBeNull();
    });

    it("never offers an answered post again when the timeline re-renders it", () => {
        const queue = new HistoryReviewQueue();
        const article = tweetArticle({ statusId: "7" });

        queue.add([article]);
        expect(queue.next()?.card.url).toContain("/status/7");

        queue.answer("https://fixupx.com/artista/status/7");
        expect(queue.answeredCount).toBe(1);
        expect(queue.hasAnswered("https://fixupx.com/artista/status/7")).toBe(true);
        expect(queue.add([tweetArticle({ statusId: "7" }), tweetArticle({ statusId: "8" })])).toBe(1);
        expect(queue.next()?.card.url).toContain("/status/8");
    });

    it("treats URL variants of the same status id as one post", () => {
        const queue = new HistoryReviewQueue();

        expect(queue.add([
            tweetArticle({ statusId: "777", handle: "artista" }),
            tweetArticle({ statusId: "777", handle: "outro_nome" })
        ])).toBe(1);

        queue.answer("https://fixupx.com/artista/status/777");
        expect(queue.hasAnswered("https://fixupx.com/outro_nome/status/777")).toBe(true);
        expect(queue.add([tweetArticle({ statusId: "777", handle: "terceiro" })])).toBe(0);
    });

    it("counts sends separately from answers and can be cleared", () => {
        const queue = new HistoryReviewQueue();

        queue.add([tweetArticle({ statusId: "1" }), tweetArticle({ statusId: "2" })]);
        queue.next();
        queue.answer("https://fixupx.com/artista/status/1");
        queue.markSent("https://fixupx.com/artista/status/1");

        expect(queue.sentCount).toBe(1);
        expect(queue.answeredCount).toBe(1);

        queue.clear();

        expect(queue.pendingCount).toBe(0);
        expect(queue.answeredCount).toBe(0);
        expect(queue.sentCount).toBe(0);
        expect(queue.hasAnswered("https://fixupx.com/artista/status/1")).toBe(false);
    });
});
