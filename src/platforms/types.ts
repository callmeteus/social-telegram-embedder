import type { SendProgressCallback } from "../core/network/SendProgress";
import type { SendResult } from "../core/types/Results";
import type { DestinationSender } from "../core/destinations";

/** Supported social network identifiers. */
export enum SocialPlatformId {
    X = "x",
    FACEBOOK = "facebook",
    E621 = "e621",
    INSTAGRAM = "instagram",
    FURAFINITY = "furaffinity",
    TIKTOK = "tiktok",
    BSKY = "bsky"
}

/** Post payload captured from the page DOM at click time. */
export interface SocialPostSnapshot {
    text: string;
    media: SocialMediaItem[];
}

/** Inline media bytes captured in the content script. */
export interface SocialMediaInlineBlob {
    base64: string;
    mimeType: string;
}

/** A single media attachment resolved from a social post. */
export interface SocialMediaItem {
    kind: "photo" | "video" | "gif";
    url: string;
    inlineBlob?: SocialMediaInlineBlob;
    /** Session storage key when inline bytes are offloaded from the runtime message. */
    inlineBlobStorageKey?: string;
    /** Background only: bytes downloaded once and reused when sending to several destinations. */
    prefetchedBlob?: Blob;
}

/** Normalized post payload used to build Telegram messages. */
export interface FetchedSocialPost {
    embedUrl: string;
    sourceUrl: string;
    text: string;
    media: SocialMediaItem[];
}

/**
 * Builds a fetched post from a content-script snapshot.
 */
export function snapshotToFetchedPost(
    normalizedUrl: string,
    snapshot: SocialPostSnapshot
): FetchedSocialPost {
    return {
        embedUrl: normalizedUrl,
        sourceUrl: normalizedUrl,
        text: snapshot.text,
        media: snapshot.media
    };
}

/** Extra context captured in the page when resolving a post in the background. */
export interface PostFetchContext {
    /** Logged-in x.com csrf token (ct0 cookie), used by the authenticated X API. */
    xCsrfToken?: string;
    /** Whether the post DOM indicates a protected (private) X account. */
    xProtectedHint?: boolean;
    /** Reports a non-fatal warning while resolving the post. */
    onWarning?: (message: string) => void;
}

/** Manifest fragments contributed by a social platform. */
export interface SocialPlatformManifest {
    matches: string[];
    hostPermissions: string[];
}

/** Contract implemented by each social network adapter. */
export interface SocialPlatform {
    id: SocialPlatformId;
    label: string;
    manifest: SocialPlatformManifest;
    injectContent(root: ParentNode): void;
    normalizePostUrl(rawUrl: string): string | null;
    fetchPost(normalizedUrl: string, context?: PostFetchContext): Promise<FetchedSocialPost | null>;
    sendPost(
        sender: DestinationSender,
        post: FetchedSocialPost,
        onProgress?: SendProgressCallback,
        captionHtml?: string,
        hasSpoiler?: boolean,
        captionAbove?: boolean
    ): Promise<SendResult>;
    progressMessages: {
        /** i18n message keys resolved via chrome.i18n at runtime. */
        fetching: string;
        invalidUrl: string;
        /** Optional status shown when the post had to be sent as a link only. */
        linkOnly?: string;
    };
}
