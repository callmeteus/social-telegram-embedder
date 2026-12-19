import type { tl } from "@mtcute/web";
import type { TelegramDialogEntry } from "../../core/telegram-user/Dialogs";
import type { TelegramPeerKind } from "../../core/types/DestinationRef";

/**
 * Page size requested from `messages.getForumTopics`. The server may return fewer topics than the limit.
 */
export const FORUM_TOPICS_PAGE_SIZE = 100;

/**
 * Upper bound of pages fetched for one forum, guarding against a server that keeps repeating an offset.
 */
const MAX_FORUM_TOPIC_PAGES = 100;

/**
 * Offset of the next `messages.getForumTopics` page.
 */
export interface ForumTopicsOffset {
    date: number;
    id: number;
    topic: number;
}

/**
 * Fields of a `messages.getForumTopics` response needed to paginate and map topics.
 */
export interface ForumTopicsPage {
    readonly topics: readonly tl.TypeForumTopic[];
    readonly messages: readonly { readonly id: number; readonly date?: number }[];
    readonly orderByCreateDate?: boolean;
}

/**
 * Group data copied onto each topic row of the picker.
 */
export interface ForumTopicGroup {
    peerId: number;
    title: string;
    kind: TelegramPeerKind;
    isArchived: boolean;
    folderIds?: number[];
}

/**
 * Computes the offset for the next page, or null when the page has no topics left to continue from.
 *
 * Telegram orders topics by last message date unless `orderByCreateDate` is set, and the response may
 * omit the last topic's message; in that case the date falls back to 0 and the topic and message ids
 * still drive pagination.
 *
 * @param page - One `messages.getForumTopics` response.
 * @returns Next page offset, or null when there is nothing to paginate.
 */
export function nextForumTopicsOffset(page: ForumTopicsPage): ForumTopicsOffset | null {
    let last: tl.RawForumTopic | null = null;

    for (const topic of page.topics) {
        if (topic._ === "forumTopic") {
            last = topic;
        }
    }

    if (!last) {
        return null;
    }

    const lastMessageDate = page.messages.find((message) => message.id === last.topMessage)?.date;
    const date = page.orderByCreateDate ? last.date : lastMessageDate ?? 0;

    return {
        date,
        id: last.topMessage,
        topic: last.id
    };
}

/**
 * Yields every forum topic of one forum across all server pages.
 *
 * Telegram can return fewer topics than the requested limit, so pagination must follow the offset
 * until a page repeats or runs out. Duplicate topics and deleted placeholders are skipped.
 *
 * @param fetchPage - Loads one page for the given offset, or the first page when null.
 * @returns Async iterator over raw forum topics.
 */
export async function* iterateForumTopics(
    fetchPage: (offset: ForumTopicsOffset | null) => Promise<ForumTopicsPage>
): AsyncGenerator<tl.RawForumTopic> {
    const seen = new Set<number>();
    let offset: ForumTopicsOffset | null = null;

    for (let pageIndex = 0; pageIndex < MAX_FORUM_TOPIC_PAGES; pageIndex++) {
        const page = await fetchPage(offset);
        let added = 0;

        for (const topic of page.topics) {
            if (topic._ !== "forumTopic" || seen.has(topic.id)) {
                continue;
            }

            seen.add(topic.id);
            added++;
            yield topic;
        }

        const next = nextForumTopicsOffset(page);

        if (!next || added === 0 || (offset !== null && sameOffset(offset, next))) {
            return;
        }

        offset = next;
    }
}

/**
 * Turns a raw forum topic into a picker row that shares its group's avatar and folders.
 *
 * @param topic - Raw forum topic from `messages.getForumTopics`.
 * @param group - Parent group data.
 * @returns Picker entry for the topic.
 */
export function mapForumTopicToEntry(topic: tl.RawForumTopic, group: ForumTopicGroup): TelegramDialogEntry {
    return {
        peerId: group.peerId,
        kind: group.kind,
        title: topic.title,
        canPost: !topic.closed,
        isPinned: Boolean(topic.pinned),
        isArchived: group.isArchived,
        lastMessageAt: topic.date * 1000,
        hasAvatar: false,
        folderIds: group.folderIds,
        topicId: topic.id,
        parentTitle: group.title
    };
}

function sameOffset(left: ForumTopicsOffset, right: ForumTopicsOffset): boolean {
    return left.date === right.date && left.id === right.id && left.topic === right.topic;
}
