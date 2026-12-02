import { PublishChannelId, PublishPrivacy, type SocialProfileKind } from "../types/Publish";

const FacebookAudiences: PublishPrivacy[] = [
    PublishPrivacy.PUBLIC,
    PublishPrivacy.FRIENDS,
    PublishPrivacy.FRIENDS_EXCEPT,
    PublishPrivacy.FRIENDS_SPECIFIC,
    PublishPrivacy.ONLY_ME
];

/**
 * Audience options per channel and destination kind.
 *
 * @param channelId - Channel identifier.
 * @param destinationKind - Profile or page kind.
 * @returns Accepted audiences, in display order.
 */
export function getPrivacyOptions(
    channelId: PublishChannelId,
    destinationKind: SocialProfileKind = "profile"
): PublishPrivacy[] {
    switch (channelId) {
        case PublishChannelId.TELEGRAM_STORY:
            return [PublishPrivacy.PUBLIC, PublishPrivacy.CONTACTS, PublishPrivacy.CLOSE_FRIENDS];
        case PublishChannelId.FACEBOOK_FEED:
        case PublishChannelId.FACEBOOK_STORY:
            return destinationKind === "page" ? [PublishPrivacy.PUBLIC] : FacebookAudiences;
        case PublishChannelId.INSTAGRAM_STORY:
            return [PublishPrivacy.PUBLIC, PublishPrivacy.CLOSE_FRIENDS];
        default:
            return [PublishPrivacy.PUBLIC];
    }
}

/**
 * Safe default audience for a channel.
 *
 * @param channelId - Channel identifier.
 * @param destinationKind - Profile or page kind.
 * @returns Default audience.
 */
export function defaultPrivacy(channelId: PublishChannelId, destinationKind: SocialProfileKind = "profile"): PublishPrivacy {
    const options = getPrivacyOptions(channelId, destinationKind);

    return options[0] ?? PublishPrivacy.PUBLIC;
}

/**
 * True when the channel offers more than one audience.
 *
 * @param channelId - Channel identifier.
 * @param destinationKind - Profile or page kind.
 * @returns True when the channel offers more than one audience.
 */
export function isPrivacyConfigurable(
    channelId: PublishChannelId,
    destinationKind: SocialProfileKind = "profile"
): boolean {
    return getPrivacyOptions(channelId, destinationKind).length > 1;
}

/**
 * Coerces an untrusted audience to one the channel accepts.
 *
 * @param channelId - Channel identifier.
 * @param destinationKind - Profile or page kind.
 * @param value - Value to check.
 * @returns The result.
 */
export function normalizePrivacy(
    channelId: PublishChannelId,
    destinationKind: SocialProfileKind,
    value: unknown
): PublishPrivacy {
    const options = getPrivacyOptions(channelId, destinationKind);

    return options.find((option) => option === value) ?? defaultPrivacy(channelId, destinationKind);
}

/**
 * True for audiences that need a friend list chosen on the site.
 *
 * @param privacy - Audience.
 * @returns True when the list is chosen on the site.
 */
export function requiresManualAudience(privacy: PublishPrivacy): boolean {
    return privacy === PublishPrivacy.FRIENDS_EXCEPT || privacy === PublishPrivacy.FRIENDS_SPECIFIC;
}

/**
 * i18n key with the audience label.
 *
 * @param privacy - Audience.
 * @returns i18n key with the audience label.
 */
export function privacyLabelKey(privacy: PublishPrivacy): string {
    switch (privacy) {
        case PublishPrivacy.CONTACTS:
            return "privacyContacts";
        case PublishPrivacy.CLOSE_FRIENDS:
            return "privacyCloseFriends";
        case PublishPrivacy.FRIENDS:
            return "privacyFriends";
        case PublishPrivacy.FRIENDS_EXCEPT:
            return "privacyFriendsExcept";
        case PublishPrivacy.FRIENDS_SPECIFIC:
            return "privacyFriendsSpecific";
        case PublishPrivacy.ONLY_ME:
            return "privacyOnlyMe";
        default:
            return "privacyPublic";
    }
}
