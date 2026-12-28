import { describe, expect, it } from "vitest";
import {
    bskyPostUrlFromItem,
    buildBskyCaptionText,
    buildBskySnapshot,
    extractBskyAttribution,
    extractBskyMedia,
    extractBskyPostText,
    findBskyActionControl,
    findBskyMainPostText,
    findBskyPostItems,
    findBskyVideo,
    isBskyPostItem
} from "../src/platforms/bsky/content/BskyPostDom";
import { injectBskyContent } from "../src/platforms/bsky/content/InjectButton";

const feedItemMarkup = `
    <div data-testid="feedItem-by-ral-jiktar.bsky.social">
        <div data-testid="contentHider-post">
            <a href="/profile/ral-jiktar.bsky.social" data-no-ctx="true">
                <img src="https://cdn.bsky.app/img/avatar/plain/did:plc:abc/000@jpeg" alt="avatar">
            </a>
            <a href="/profile/reposter.example" data-no-ctx="true">Repostado por Repost Fan</a>
            <a href="/profile/ral-jiktar.bsky.social" data-no-ctx="true">Rál @ral-jiktar.bsky.social</a>
            <a href="/profile/ral-jiktar.bsky.social/post/3kabc" data-no-ctx="true">1:23</a>
            <div data-testid="postText">
                <div>Primeiro parágrafo</div>
                <br>
                <div>Segundo <a href="/profile/tag.example">parágrafo</a></div>
            </div>
            <img src="https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/bafkreiabc@jpeg" alt="foto">
            <img src="https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/bafkreiabc@jpeg" alt="foto repetida">
            <img src="https://video.bsky.app/watch/did:plc:abc/bafkvideocid/thumbnail.jpg" alt="video">
        </div>
    </div>
`;

const quoteItemMarkup = `
    <div data-testid="feedItem-by-alice.example">
        <a href="/profile/alice.example" data-no-ctx="true">Alice @alice.example</a>
        <div data-testid="postText"><div>Texto principal</div></div>
        <div data-testid="contentHider-post">
            <a href="/profile/alice.example/post/3korig" data-no-ctx="true">1:23</a>
            <a href="/profile/bob.example" data-no-ctx="true">Bob @bob.example</a>
            <div data-testid="postText"><div>Texto da citação</div></div>
        </div>
    </div>
`;

describe("findBskyPostItems", () => {
    it("finds feed and thread items in the scanned subtree", () => {
        document.body.innerHTML = `${feedItemMarkup}
            <div data-testid="postThreadItem-by-alice.example"><div data-testid="postText"><div>x</div></div></div>`;

        const items = findBskyPostItems(document);

        expect(items).toHaveLength(2);
        expect(isBskyPostItem(items[0] as Element)).toBe(true);
    });

    it("does not recurse into nested feed items", () => {
        document.body.innerHTML = `<div data-testid="feedItem-by-a.example">${feedItemMarkup}</div>`;

        expect(findBskyPostItems(document)).toHaveLength(1);
    });
});

describe("extractBskyPostText", () => {
    it("preserves paragraph breaks from divs and br elements", () => {
        document.body.innerHTML = feedItemMarkup;

        const postText = findBskyMainPostText(document.body.firstElementChild as Element);

        expect(extractBskyPostText(postText as Element))
            .toBe("Primeiro parágrafo\n\nSegundo parágrafo");
    });
});

describe("findBskyMainPostText", () => {
    it("picks the main postText and skips the quote's own postText", () => {
        document.body.innerHTML = quoteItemMarkup;

        const item = document.body.firstElementChild as Element;
        const main = findBskyMainPostText(item);

        expect(extractBskyPostText(main as Element)).toBe("Texto principal");
    });
});

describe("bskyPostUrlFromItem", () => {
    it("reads the post link inside the item", () => {
        document.body.innerHTML = quoteItemMarkup;

        const item = document.body.firstElementChild as Element;

        expect(bskyPostUrlFromItem(item)).toBe("https://bsky.app/profile/alice.example/post/3korig");
    });
});

describe("extractBskyAttribution", () => {
    it("resolves the author from the post URL and reposter from the header link", () => {
        document.body.innerHTML = feedItemMarkup;

        const item = document.body.firstElementChild as Element;
        const attribution = extractBskyAttribution(item, "https://bsky.app/profile/ral-jiktar.bsky.social/post/3kabc");

        expect(attribution.authorName).toBe("Rál");
        expect(attribution.authorHandle).toBe("ral-jiktar.bsky.social");
        expect(attribution.authorUrl).toBe("https://bsky.app/profile/ral-jiktar.bsky.social");
        expect(attribution.repostedBy).toBe("Repost Fan");
    });
});

describe("extractBskyMedia", () => {
    it("upgrades feed thumbnails to fullsize, dedupes and skips avatars and video thumbnails", () => {
        document.body.innerHTML = feedItemMarkup;

        const item = document.body.firstElementChild as Element;
        const media = extractBskyMedia(item);

        expect(media).toEqual([{
            kind: "photo",
            url: "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafkreiabc@jpeg"
        }]);
    });
});

describe("findBskyVideo", () => {
    it("derives the playlist URL from the video thumbnail", () => {
        document.body.innerHTML = feedItemMarkup;

        const item = document.body.firstElementChild as Element;

        expect(findBskyVideo(item)).toEqual({
            thumbnailUrl: "https://video.bsky.app/watch/did:plc:abc/bafkvideocid/thumbnail.jpg",
            playlistUrl: "https://video.bsky.app/watch/did:plc:abc/bafkvideocid/playlist.m3u8"
        });
    });

    it("prefers the playing video element source", () => {
        document.body.innerHTML = `
            <div data-testid="feedItem-by-x.example">
                <img src="https://video.bsky.app/watch/did:plc:abc/cid/thumbnail.jpg" alt="v">
                <video src="https://video.bsky.app/watch/did:plc:abc/cid/playlist.m3u8"></video>
            </div>`;

        const item = document.body.firstElementChild as Element;

        expect(findBskyVideo(item)?.playlistUrl)
            .toBe("https://video.bsky.app/watch/did:plc:abc/cid/playlist.m3u8");
    });

    it("returns null for image-only posts", () => {
        document.body.innerHTML = `
            <div data-testid="feedItem-by-x.example">
                <img src="https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/cid@jpeg" alt="i">
            </div>`;

        expect(findBskyVideo(document.body.firstElementChild as Element)).toBeNull();
    });
});

describe("buildBskySnapshot", () => {
    it("builds the caption text with attribution and repost marker", async () => {
        document.body.innerHTML = feedItemMarkup;

        const item = document.body.firstElementChild as Element;
        const snapshot = await buildBskySnapshot(item);

        expect(snapshot.text).toContain("Repost Fan");
        expect(snapshot.text).toContain("Rál");
        expect(snapshot.text).toContain("Primeiro parágrafo");
        // The video thumbnail is kept as fallback because the playlist download fails in jsdom.
        expect(snapshot.media).toHaveLength(2);
    });
});

describe("injectBskyContent", () => {
    it("appends a send button next to the last action control", () => {
        document.body.innerHTML = `
            <div data-testid="feedItem-by-ral-jiktar.bsky.social">
                <a href="/profile/ral-jiktar.bsky.social" data-no-ctx="true">Rál @ral-jiktar.bsky.social</a>
                <a href="/profile/ral-jiktar.bsky.social/post/3kabc" data-no-ctx="true">1:23</a>
                <div data-testid="postText"><div>Olá</div></div>
                <div class="action-row">
                    <button data-testid="replyBtn"></button>
                    <button data-testid="repostBtn"></button>
                    <button data-testid="likeBtn"></button>
                </div>
            </div>`;

        injectBskyContent(document);

        const button = document.querySelector(".x2tg-send-button--bsky");
        const row = document.querySelector(".action-row");

        expect(button).not.toBeNull();
        expect(button?.parentElement).toBe(row);
        expect(row?.lastElementChild).toBe(button);
        expect(button?.previousElementSibling?.getAttribute("data-testid")).toBe("likeBtn");
        expect(button?.getAttribute("aria-label")).toBe("Send to Telegram");
        expect(button?.querySelectorAll("svg path")).toHaveLength(1);
    });

    it("does not duplicate the button on repeated scans", () => {
        document.body.innerHTML = feedItemMarkup;

        const item = document.body.firstElementChild as Element;
        const row = document.createElement("div");
        row.innerHTML = "<button data-testid=\"likeBtn\"></button>";
        item.appendChild(row);

        injectBskyContent(document);
        injectBskyContent(document);

        expect(document.querySelectorAll(".x2tg-send-button--bsky")).toHaveLength(1);
    });

    it("inserts next to the column wrapper of right-cluster controls, not inside it", () => {
        document.body.innerHTML = `
            <div data-testid="feedItem-by-x.example">
                <a href="/profile/x.example/post/1" data-no-ctx="true">1:00</a>
                <div class="action-row" style="display: flex;">
                    <div class="slot" style="display: flex; flex-direction: column;">
                        <button data-testid="postDropdownBtn"></button>
                    </div>
                </div>
            </div>`;

        injectBskyContent(document);

        const slot = document.querySelector(".slot");
        const button = document.querySelector(".x2tg-send-button--bsky");

        expect(slot?.children).toHaveLength(1);
        expect(slot?.nextElementSibling).toBe(button);
        expect(button?.parentElement).toBe(slot?.parentElement);
    });

    it("returns null when the item has no action control to clone", () => {
        document.body.innerHTML = feedItemMarkup;

        const item = document.body.firstElementChild as Element;

        expect(findBskyActionControl(item)).toBeNull();
    });
});
