import { scripting, tabs } from "../../core/extension/BrowserApi";
import type { SocialProfileConnection } from "../../core/types/Config";
import {
    PublishKind,
    PublishOutcomeState,
    type PublishPrivacy,
    type StorySticker
} from "../../core/types/Publish";
import { SocialNetworkId } from "../../core/types/SocialNetwork";
import type { SendResult } from "../../core/types/Results";
import type { SocialMediaItem } from "../../platforms/types";
import type { SitePublishMedia, SitePublishPayload, SitePublishResponse } from "../../core/types/SitePublish";
import { SitePublishMessageType } from "../../core/types/SitePublish";

const MaximumSiteMediaBytes = 4 * 1024 * 1024;
const SiteComposeTimeoutMs = 60_000;

const NetworkHosts: Record<string, string> = {
    [SocialNetworkId.X]: "https://x.com/*",
    [SocialNetworkId.FACEBOOK]: "https://www.facebook.com/*",
    [SocialNetworkId.INSTAGRAM]: "https://www.instagram.com/*"
};

const NetworkHome: Record<string, string> = {
    [SocialNetworkId.X]: "https://x.com/compose/post",
    [SocialNetworkId.FACEBOOK]: "https://www.facebook.com/",
    [SocialNetworkId.INSTAGRAM]: "https://www.instagram.com/"
};

/**
 * Converts composer media into base64 payloads the content script can turn into files.
 */
async function toSiteMedia(media: SocialMediaItem[]): Promise<SitePublishMedia[]> {
    const payloads: SitePublishMedia[] = [];

    for (const item of media) {
        const blob = item.inlineBlob
            ? new Blob([toArrayBuffer(base64ToBytes(item.inlineBlob.base64))], { type: item.inlineBlob.mimeType })
            : null;

        if (!blob) {
            continue;
        }

        if (blob.size > MaximumSiteMediaBytes) {
            continue;
        }

        payloads.push({
            kind: item.kind,
            mimeType: blob.type || item.inlineBlob?.mimeType || "image/jpeg",
            base64: item.inlineBlob?.base64 ?? ""
        });
    }

    return payloads;
}

function base64ToBytes(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index++) {
        bytes[index] = binary.charCodeAt(index);
    }

    return bytes;
}

/**
 * Copies bytes into a plain ArrayBuffer, which Blob accepts.
 */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const buffer = new ArrayBuffer(bytes.byteLength);

    new Uint8Array(buffer).set(bytes);
    return buffer;
}

/**
 * Opens the network tab, injecting the content script when the tab was already open without it.
 */
async function ensureNetworkTab(network: SocialNetworkId): Promise<number> {
    const pattern = NetworkHosts[network] ?? "https://x.com/*";
    const existing = await tabs.query({ url: pattern });

    if (existing[0]?.id !== undefined) {
        return existing[0].id;
    }

    const created = await tabs.create({
        url: NetworkHome[network] ?? "https://x.com/compose/post",
        active: true
    });

    if (created.id === undefined) {
        throw new Error("siteNotOpen");
    }

    return created.id;
}

/**
 * Sends the publish request to the content script and waits for its response.
 */
async function sendToTab(tabId: number, payload: SitePublishPayload): Promise<SitePublishResponse> {
    try {
        return await tabs.sendMessage(tabId, {
            type: SitePublishMessageType.REQUEST,
            payload
        }) as SitePublishResponse;
    } catch (err) {
        console.debug("[publish] content script missing, injecting: %O", err);
        await scripting.executeScript({ target: { tabId }, files: ["content.js"] });
        await new Promise((resolve) => setTimeout(resolve, 800));

        return await tabs.sendMessage(tabId, {
            type: SitePublishMessageType.REQUEST,
            payload
        }) as SitePublishResponse;
    }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return Promise.race([
        promise,
        new Promise<T>((_resolve, reject) => {
            setTimeout(() => reject(new Error("siteTimeout")), timeoutMs);
        })
    ]);
}

/**
 * Pre-fills the composer of a social profile through the browser session.
 * It never clicks publish: the user confirms on the site.
 *
 * @param params - Profile, content, audience and stickers.
 * @returns Send result with the prefill state or the failure.
 */
export async function publishToSite(params: {
    profile: SocialProfileConnection;
    kind: PublishKind;
    text: string;
    media: SocialMediaItem[];
    privacy?: PublishPrivacy;
    stickers?: StorySticker[];
}): Promise<SendResult> {
    const media = await toSiteMedia(params.media);

    if (params.media.length > 0 && media.length === 0) {
        return { ok: false, error: "siteMediaUnsupported" };
    }

    const payload: SitePublishPayload = {
        network: params.profile.network,
        profileUrl: params.profile.profileUrl,
        kind: params.kind,
        text: params.text,
        media,
        privacy: params.privacy,
        stickers: params.stickers ?? []
    };

    try {
        const tabId = await ensureNetworkTab(params.profile.network);
        const response = await withTimeout(sendToTab(tabId, payload), SiteComposeTimeoutMs);

        if (!response?.ok) {
            return { ok: false, error: response?.error ?? "siteLayoutChanged" };
        }

        return {
            ok: true,
            state: PublishOutcomeState.PREFILLED,
            privacyApplied: response.privacyApplied !== false,
            stickersApplied: response.stickersApplied !== false
        };
    } catch (err) {
        console.debug("[publish] site prefill failed: %O", err);

        return {
            ok: false,
            error: err instanceof Error ? err.message : "siteTimeout"
        };
    }
}
