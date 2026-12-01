export type {
    DestinationChannel,
    DiscordDestinationChannel,
    ExtensionConfig,
    SendConnection,
    TelegramAccountConnection,
    TelegramBotConnection,
    TelegramDestinationChannel
} from "./Config";
export { CurrentConfigVersion, DestinationProvider, SendConnectionType, createDefaultExtensionConfig } from "./Config";
export {
    DestinationRefType,
    MaxDestinationsPerSend,
    MaxRecentDestinations,
    TelegramPeerKind,
    getDestinationRefKey,
    type ChannelDestinationRef,
    type DestinationRef,
    type RecentDestination,
    type TelegramPeerDestinationRef
} from "./DestinationRef";
export type {
    DestinationSendOutcome,
    DiscoverChannelsResponse,
    SendPostAccepted,
    SendPostResponse,
    SendPostResult,
    SendResult
} from "./Results";
export { isSendPostAccepted } from "./Results";
export {
    RuntimeMessageType,
    type ChannelPhotoResponse,
    type DiscoverChannelsMessage,
    type GetBotInfoMessage,
    type GetChannelPhotoMessage,
    type PublishCrossPostMessage,
    type RuntimeMessage,
    type SendPostMessage,
    type TestChannelMessage
} from "./Messages";
