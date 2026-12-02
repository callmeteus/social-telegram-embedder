import type { PublishKind, PublishPrivacy, StorySticker } from "./Publish";
import type { SocialNetworkId } from "./SocialNetwork";

/**
 * Media sent to the content script as base64.
 */
export interface SitePublishMedia {
    kind: "photo" | "video" | "gif";
    mimeType: string;
    base64: string;
}

/**
 * Everything the content script needs to pre-fill a site composer.
 */
export interface SitePublishPayload {
    network: SocialNetworkId;
    profileUrl: string;
    kind: PublishKind;
    text: string;
    media: SitePublishMedia[];
    privacy?: PublishPrivacy;
    stickers: StorySticker[];
}

/**
 * Message types used between the worker and the content script.
 */
export enum SitePublishMessageType {
    REQUEST = "SITE_PUBLISH_REQUEST",
    DONE = "SITE_PUBLISH_DONE"
}

/**
 * Request sent from the worker to the content script.
 */
export interface SitePublishRequest {
    type: SitePublishMessageType.REQUEST;
    payload: SitePublishPayload;
}

/**
 * Result of pre-filling the site composer.
 */
export interface SitePublishResponse {
    ok: boolean;
    error?: string;
    privacyApplied?: boolean;
    stickersApplied?: boolean;
}
