import { AtSign, Bot, Camera, Hash, Link2, MapPin, Megaphone, Send, ThumbsUp, User, Users, X } from "lucide-static";
import { createLucideSvgElement } from "../core/ui/LucideIcon";
import { TelegramPeerKind } from "../core/types/DestinationRef";
import { StoryStickerType } from "../core/types/Publish";
import { SocialNetworkId } from "../core/types/SocialNetwork";

const NetworkMarkup: Record<SocialNetworkId, string> = {
    [SocialNetworkId.TELEGRAM]: Send,
    [SocialNetworkId.X]: X,
    [SocialNetworkId.FACEBOOK]: ThumbsUp,
    [SocialNetworkId.INSTAGRAM]: Camera,
    [SocialNetworkId.DISCORD]: Users
};

const ChatMarkup: Record<TelegramPeerKind, string> = {
    [TelegramPeerKind.CHANNEL]: Megaphone,
    [TelegramPeerKind.GROUP]: Users,
    [TelegramPeerKind.USER]: User,
    [TelegramPeerKind.BOT]: Bot
};

const StickerMarkup: Record<StoryStickerType, string> = {
    [StoryStickerType.LINK]: Link2,
    [StoryStickerType.MENTION]: AtSign,
    [StoryStickerType.HASHTAG]: Hash,
    [StoryStickerType.LOCATION]: MapPin,
    [StoryStickerType.TELEGRAM_POST]: Send
};

function build(markup: string, size: number, className: string): SVGSVGElement {
    const element = createLucideSvgElement(markup, size);

    for (const name of className.split(/\s+/).filter(Boolean)) {
        element.classList.add(name);
    }

    return element;
}

/**
 * Icon of a network.
 *
 * @param network - Social network.
 * @param size - Icon size in pixels.
 * @returns Icon element.
 */
export function networkIcon(network: SocialNetworkId, size = 16): SVGSVGElement {
    return build(NetworkMarkup[network], size, `channel-icon channel-icon--${network}`);
}

/**
 * Icon of a Telegram chat kind.
 *
 * @param kind - Telegram chat kind.
 * @param size - Icon size in pixels.
 * @returns Icon element.
 */
export function chatIcon(kind: TelegramPeerKind, size = 14): SVGSVGElement {
    return build(ChatMarkup[kind], size, "channel-icon channel-icon--chat");
}

/**
 * Icon of a story sticker type.
 *
 * @param type - Sticker type.
 * @param size - Icon size in pixels.
 * @returns Icon element.
 */
export function stickerIcon(type: StoryStickerType, size = 14): SVGSVGElement {
    return build(StickerMarkup[type], size, "channel-icon channel-icon--sticker");
}
