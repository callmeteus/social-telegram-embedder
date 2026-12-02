import { PublishChannelId, PublishKind, type PublishChannelProfile } from "../core/types/Publish";
import { getPublishChannel } from "../core/publish/PublishChannels";

/**
 * Summary shown in the composer footer.
 */
export interface SelectionSummary {
    channels: number;
    networks: number;
    stories: number;
    feeds: number;
}

/**
 * Removes a channel from the draft, keeping the order of the others.
 *
 * @param active - Selected channels.
 * @param channelId - Channel to remove.
 * @returns Channels without the removed one.
 */
export function removeChannel(active: PublishChannelId[], channelId: PublishChannelId): PublishChannelId[] {
    return active.filter((entry) => entry !== channelId);
}

/**
 * Adds a channel back at the position it occupies in the full channel order.
 *
 * @param active - Currently selected channels.
 * @param channelId - Channel identifier.
 * @param order - Order.
 * @returns Matching items.
 */
export function restoreChannel(
    active: PublishChannelId[],
    channelId: PublishChannelId,
    order: PublishChannelId[]
): PublishChannelId[] {
    if (active.includes(channelId)) {
        return active;
    }

    const rank = order.indexOf(channelId);
    const next = [...active, channelId];

    next.sort((left, right) => order.indexOf(left) - order.indexOf(right));

    if (rank === -1) {
        return active;
    }

    return next;
}

/**
 * True when the channel is part of the draft.
 *
 * @param active - Selected channels.
 * @param channelId - Channel to check.
 * @returns True when the channel is selected.
 */
export function isChannelActive(active: PublishChannelId[], channelId: PublishChannelId): boolean {
    return active.includes(channelId);
}

/**
 * Summarizes the selected channels for the footer.
 *
 * @param active - Selected channels.
 * @param profiles - Profiles of the selected channels.
 * @returns Counts shown in the footer.
 */
export function summarizeSelection(
    active: PublishChannelId[],
    profiles: PublishChannelProfile[] = active.map(getPublishChannel)
): SelectionSummary {
    const networks = new Set(profiles.map((profile) => profile.network));
    let stories = 0;
    let feeds = 0;

    for (const profile of profiles) {
        if (profile.kind === PublishKind.STORY) {
            stories += 1;
        } else {
            feeds += 1;
        }
    }

    return {
        channels: active.length,
        networks: networks.size,
        stories,
        feeds
    };
}
