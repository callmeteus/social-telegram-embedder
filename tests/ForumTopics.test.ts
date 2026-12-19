import type { tl } from "@mtcute/web";
import { describe, expect, it } from "vitest";
import {
    iterateForumTopics,
    mapForumTopicToEntry,
    nextForumTopicsOffset,
    type ForumTopicsOffset,
    type ForumTopicsPage
} from "../src/background/telegram-user/ForumTopics";
import { TelegramPeerKind } from "../src/core/types/DestinationRef";

function rawTopic(id: number, overrides: Partial<tl.RawForumTopic> = {}): tl.RawForumTopic {
    return {
        _: "forumTopic",
        id,
        date: 1_700_000_000 + id,
        peer: { _: "peerChannel", channelId: 5 },
        title: `Topic ${id}`,
        iconColor: 0x6fb9f0,
        topMessage: 1000 + id,
        readInboxMaxId: 0,
        readOutboxMaxId: 0,
        unreadCount: 0,
        unreadMentionsCount: 0,
        unreadReactionsCount: 0,
        unreadPollVotesCount: 0,
        fromId: { _: "peerChannel", channelId: 5 },
        notifySettings: { _: "peerNotifySettings" },
        ...overrides
    };
}

describe("iterateForumTopics", () => {
    it("loads every page when the server returns a shorter page and omits the last message", async () => {
        const firstPage = Array.from({ length: 32 }, (_, index) => rawTopic(index + 1));
        const secondPage = Array.from({ length: 13 }, (_, index) => rawTopic(index + 33));
        const offsets: (ForumTopicsOffset | null)[] = [];
        const pages: ForumTopicsPage[] = [
            {
                topics: firstPage,
                messages: firstPage.map((topic) => ({ id: topic.topMessage, date: 2_000 + topic.id }))
            },
            {
                topics: secondPage,
                messages: secondPage.slice(0, -1).map((topic) => ({ id: topic.topMessage, date: 3_000 + topic.id }))
            },
            { topics: [], messages: [] }
        ];
        const ids: number[] = [];

        for await (const topic of iterateForumTopics(async (offset) => {
            offsets.push(offset);
            return pages[offsets.length - 1] ?? { topics: [], messages: [] };
        })) {
            ids.push(topic.id);
        }

        expect(ids).toHaveLength(45);
        expect(ids).toEqual(Array.from({ length: 45 }, (_, index) => index + 1));
        expect(offsets[0]).toBeNull();
        expect(offsets[1]).toEqual({ date: 2_000 + 32, id: 1_032, topic: 32 });
        expect(offsets[2]).toEqual({ date: 0, id: 1_045, topic: 45 });
    });

    it("skips deleted placeholders and stops when a server repeats a page", async () => {
        const topics: tl.TypeForumTopic[] = [
            rawTopic(1),
            { _: "forumTopicDeleted", id: 2 },
            rawTopic(3)
        ];
        let calls = 0;
        const ids: number[] = [];

        for await (const topic of iterateForumTopics(async () => {
            calls++;
            return { topics, messages: [{ id: 1_003, date: 5_000 }] };
        })) {
            ids.push(topic.id);
        }

        expect(ids).toEqual([1, 3]);
        expect(calls).toBe(2);
    });

    it("uses the topic creation date as offset when topics are ordered by creation date", () => {
        expect(nextForumTopicsOffset({
            topics: [rawTopic(7, { date: 4_200 })],
            messages: [{ id: 1_007, date: 9_999 }],
            orderByCreateDate: true
        })).toEqual({ date: 4_200, id: 1_007, topic: 7 });
    });
});

describe("mapForumTopicToEntry", () => {
    it("maps topic fields and keeps the group data", () => {
        const entry = mapForumTopicToEntry(rawTopic(9, { title: "Fofocas", closed: true, pinned: true }), {
            peerId: -1_005,
            title: "Grupo",
            kind: TelegramPeerKind.GROUP,
            isArchived: true,
            folderIds: [2]
        });

        expect(entry).toEqual({
            peerId: -1_005,
            kind: TelegramPeerKind.GROUP,
            title: "Fofocas",
            canPost: false,
            isPinned: true,
            isArchived: true,
            lastMessageAt: 1_700_000_009_000,
            hasAvatar: false,
            folderIds: [2],
            topicId: 9,
            parentTitle: "Grupo"
        });
    });
});
