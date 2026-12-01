import { describe, expect, it } from "vitest";
import { adaptContentForChannel } from "../src/core/publish/ContentAdapter";
import { getPublishChannel } from "../src/core/publish/PublishChannels";
import { defaultPrivacy, getPrivacyOptions, normalizePrivacy } from "../src/core/publish/PrivacyOptions";
import { clampToCanvas, snapPlacement, toTelegramStickerArea } from "../src/core/publish/StoryStickerPlacement";
import { removeChannel, restoreChannel, summarizeSelection } from "../src/composer/ChannelSelection";
import { PublishChannelId, PublishPrivacy, StoryStickerType } from "../src/core/types/Publish";

const shared = {
    text: "Olá **mundo**. Link: https://example.com/x #a #b #c",
    media: []
};

describe("ContentAdapter", () => {
    it("keeps markdown and links on Telegram, producing bold HTML", () => {
        const adapted = adaptContentForChannel(getPublishChannel(PublishChannelId.TELEGRAM_FEED), shared);

        expect(adapted.text).toContain("**mundo**");
        expect(adapted.captionHtml).toContain("<b>mundo</b>");
        expect(adapted.changes.some((change) => change.id === "markdown-kept")).toBe(true);
    });

    it("strips markdown, truncates and caps hashtags on X", () => {
        const channel = getPublishChannel(PublishChannelId.X_FEED);
        const adapted = adaptContentForChannel(channel, { text: `${"a ".repeat(300)}#a #b #c`, media: [] });

        expect(adapted.text).not.toContain("**");
        expect(adapted.text.length).toBeLessThanOrEqual(280);
        expect(adapted.text.match(/#/g)?.length ?? 0).toBeLessThanOrEqual(2);
        expect(adapted.changes.some((change) => change.id === "truncated")).toBe(true);
    });

    it("moves the link into the comment on Facebook feed", () => {
        const adapted = adaptContentForChannel(getPublishChannel(PublishChannelId.FACEBOOK_FEED), shared);

        expect(adapted.text).not.toContain("https://example.com/x");
        expect(adapted.comment).toContain("https://example.com/x");
        expect(adapted.changes.some((change) => change.id === "link-moved-to-comment")).toBe(true);
    });

    it("removes link and hashtags from an Instagram story", () => {
        const adapted = adaptContentForChannel(getPublishChannel(PublishChannelId.INSTAGRAM_STORY), shared);

        expect(adapted.text).not.toContain("https://");
        expect(adapted.text).not.toContain("#a");
    });
});

describe("PrivacyOptions", () => {
    it("offers the full Facebook audience set for profiles and only public for pages", () => {
        expect(getPrivacyOptions(PublishChannelId.FACEBOOK_STORY, "profile")).toHaveLength(5);
        expect(getPrivacyOptions(PublishChannelId.FACEBOOK_STORY, "page")).toEqual([PublishPrivacy.PUBLIC]);
    });

    it("offers Telegram story audiences and falls back safely", () => {
        expect(getPrivacyOptions(PublishChannelId.TELEGRAM_STORY)).toEqual([
            PublishPrivacy.PUBLIC,
            PublishPrivacy.CONTACTS,
            PublishPrivacy.CLOSE_FRIENDS
        ]);
        expect(normalizePrivacy(PublishChannelId.TELEGRAM_STORY, "profile", "friends")).toBe(defaultPrivacy(PublishChannelId.TELEGRAM_STORY));
    });
});

describe("StoryStickerPlacement", () => {
    it("snaps near the guides and keeps free positions outside them", () => {
        expect(snapPlacement({ x: 0.52, y: 0.79 }).placement).toEqual({ x: 0.5, y: 0.78 });

        const free = snapPlacement({ x: 0.31, y: 0.64 }).placement;

        expect(free.x).toBe(0.31);
        expect(free.y).toBe(0.64);
    });

    it("allows leaving the safe area but clamps to the canvas", () => {
        expect(clampToCanvas({ x: -1, y: 2 })).toEqual({ x: 0.03, y: 0.97 });
        expect(snapPlacement({ x: 0.05, y: 0.05 }).placement).toEqual({ x: 0.05, y: 0.05 });
    });

    it("builds a Telegram URL area from a link sticker", () => {
        const area = toTelegramStickerArea({
            id: "link",
            type: StoryStickerType.LINK,
            value: "https://example.com",
            placement: { x: 0.5, y: 0.5 }
        });

        expect(area).toMatchObject({ kind: "url", url: "https://example.com", x: 50, y: 50 });
    });
});

describe("ChannelSelection", () => {
    it("removes and restores a channel in the original order", () => {
        const order = [PublishChannelId.TELEGRAM_FEED, PublishChannelId.X_FEED, PublishChannelId.INSTAGRAM_FEED];
        const removed = removeChannel(order, PublishChannelId.X_FEED);

        expect(removed).toEqual([PublishChannelId.TELEGRAM_FEED, PublishChannelId.INSTAGRAM_FEED]);
        expect(restoreChannel(removed, PublishChannelId.X_FEED, order)).toEqual(order);
    });

    it("summarizes feeds, stories and networks", () => {
        const summary = summarizeSelection([
            PublishChannelId.TELEGRAM_FEED,
            PublishChannelId.TELEGRAM_STORY,
            PublishChannelId.X_FEED
        ]);

        expect(summary).toEqual({ channels: 3, networks: 2, stories: 1, feeds: 2 });
    });
});
