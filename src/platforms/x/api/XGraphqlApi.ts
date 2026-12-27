import { preferTwitterLargeMediaUrl } from "../../../core/media/TwitterMediaUrl";
import { buildSocialPostText, SocialCaptionAuthorStyle } from "../../../core/telegram/SocialCaption";
import { pickTelegramSafeVideoUrl } from "./TweetVideo";
import type { FetchedTweet, FixupxTweetIdentity, TweetMediaItem } from "./FixupxApi";

/**
 * Public web bearer token shipped by the x.com web client.
 */
const X_WEB_BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

/**
 * Query ids for TweetResultByRestId, newest first. X rotates them on deploy; the first id
 * that answers wins, so stale ids are skipped.
 */
const X_GRAPHQL_QUERY_IDS = [
    "8CEYnZhCp0dx9DFyyEBlbQ",
    "qxWQxcMLiTPcavz9Qy5hwQ",
    "aFvUsJm2c-oDkJV75blV6g",
    "U8lc5aomF5krJzZ9vJ9wxg",
    "Xl5pC_lBk_gcO2ItU39DQw",
    "7xflPyRiUxGVbJd4uWmbfg"
];

/**
 * Feature flags the TweetResultByRestId operation requires. Unknown flags added by X later
 * are healed from the rejection message.
 */
const X_GRAPHQL_FEATURES: Record<string, boolean> = {
    android_ad_formats_media_component_render_overlay_enabled: false,
    android_graphql_skip_api_media_color_palette: false,
    android_professional_link_spotlight_display_enabled: false,
    articles_api_enabled: true,
    articles_preview_enabled: true,
    blue_business_profile_image_shape_enabled: false,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    commerce_android_shop_module_enabled: false,
    communities_web_enable_tweet_community_results_fetch: true,
    creator_subscriptions_quote_tweet_preview_enabled: false,
    creator_subscriptions_subscription_count_enabled: false,
    creator_subscriptions_tweet_preview_api_enabled: true,
    freedom_of_speech_not_reach_fetch_enabled: true,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    grok_android_analyze_trend_fetch_enabled: false,
    grok_translations_community_note_auto_translation_is_enabled: false,
    grok_translations_community_note_translation_is_enabled: false,
    grok_translations_post_auto_translation_is_enabled: false,
    grok_translations_timeline_user_bio_auto_translation_is_enabled: false,
    hidden_profile_likes_enabled: false,
    hidden_profile_subscriptions_enabled: false,
    highlights_tweets_tab_ui_enabled: false,
    immersive_video_status_linkable_timestamps: false,
    interactive_text_enabled: false,
    longform_notetweets_consumption_enabled: true,
    longform_notetweets_inline_media_enabled: true,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_richtext_consumption_enabled: true,
    mobile_app_spotlight_module_enabled: false,
    payments_enabled: false,
    post_ctas_fetch_enabled: false,
    premium_content_api_read_enabled: false,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    profile_label_improvements_pcf_label_in_profile_enabled: false,
    responsive_web_edit_tweet_api_enabled: true,
    responsive_web_enhance_cards_enabled: false,
    responsive_web_graphql_exclude_directive_enabled: true,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true,
    responsive_web_grok_analysis_button_from_backend: true,
    responsive_web_grok_analyze_button_fetch_trends_enabled: false,
    responsive_web_grok_analyze_post_followups_enabled: true,
    responsive_web_grok_annotations_enabled: false,
    responsive_web_grok_community_note_auto_translation_is_enabled: false,
    responsive_web_grok_image_annotation_enabled: true,
    responsive_web_grok_imagine_annotation_enabled: true,
    responsive_web_grok_share_attachment_enabled: true,
    responsive_web_grok_show_grok_translated_post: false,
    responsive_web_jetfuel_frame: true,
    responsive_web_media_download_video_enabled: false,
    responsive_web_profile_redirect_enabled: false,
    responsive_web_text_conversations_enabled: false,
    responsive_web_twitter_article_notes_tab_enabled: false,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    responsive_web_twitter_blue_verified_badge_is_enabled: true,
    rweb_lists_timeline_redesign_enabled: true,
    rweb_tipjar_consumption_enabled: true,
    rweb_video_screen_enabled: false,
    rweb_video_timestamps_enabled: false,
    spaces_2022_h2_clipping: true,
    spaces_2022_h2_spaces_communities: true,
    standardized_nudges_misinfo: true,
    subscriptions_feature_can_gift_premium: false,
    subscriptions_verification_info_enabled: true,
    subscriptions_verification_info_is_identity_verified_enabled: false,
    subscriptions_verification_info_reason_enabled: true,
    subscriptions_verification_info_verified_since_enabled: true,
    super_follow_badge_privacy_enabled: false,
    super_follow_exclusive_tweet_notifications_enabled: false,
    super_follow_tweet_api_enabled: false,
    super_follow_user_api_enabled: false,
    tweet_awards_web_tipping_enabled: false,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    tweetypie_unmention_optimization_enabled: false,
    unified_cards_ad_metadata_container_dynamic_card_content_query_enabled: false,
    unified_cards_destination_url_params_enabled: false,
    verified_phone_label_enabled: false,
    vibe_api_enabled: false,
    view_counts_everywhere_api_enabled: true
};

const X_GRAPHQL_FETCH_TIMEOUT_MS = 10_000;
const X_GRAPHQL_MAX_HEALED_RETRIES = 2;

/**
 * Outcome of resolving a tweet through the logged-in x.com GraphQL API.
 */
export type XGraphqlTweetOutcome =
    | { kind: "ok"; tweet: FetchedTweet }
    | { kind: "protected" }
    | { kind: "unavailable" };

interface GraphqlResponse {
    status: number;
    payload: Record<string, unknown> | null;
}

/**
 * Fetches one tweet with the browser's logged-in x.com session (cookies + csrf token).
 *
 * @param identity - Tweet author and status id.
 * @param fixupxUrl - Normalized FixupX URL kept as the embed URL.
 * @param csrfToken - Value of the ct0 cookie read from the x.com page.
 * @returns The resolved tweet, or why it could not be resolved.
 */
export async function fetchTweetByXGraphql(
    identity: FixupxTweetIdentity,
    fixupxUrl: string,
    csrfToken: string
): Promise<XGraphqlTweetOutcome> {
    const features: Record<string, boolean> = { ...X_GRAPHQL_FEATURES };
    let healedRetries = 0;

    for (const queryId of X_GRAPHQL_QUERY_IDS) {
        while (true) {
            const response = await requestTweetResult(queryId, identity.statusId, csrfToken, features);

            if (!response) {
                return { kind: "unavailable" };
            }

            const errors = readGraphqlErrors(response.payload);

            if (response.status === 401 || response.status === 403 || response.status === 429) {
                return { kind: "unavailable" };
            }

            if (response.status >= 400 || errors.length > 0) {
                const missing = readMissingFeatureNames(errors);

                if (missing.length > 0 && healedRetries < X_GRAPHQL_MAX_HEALED_RETRIES) {
                    healedRetries += 1;

                    for (const name of missing) {
                        features[name] = false;
                    }

                    continue;
                }

                if (isQueryIdRejected(response.status, errors)) {
                    break;
                }

                if (isProtectedError(errors)) {
                    return { kind: "protected" };
                }

                return { kind: "unavailable" };
            }

            const result = readTweetResult(response.payload);

            if (!result) {
                return { kind: "unavailable" };
            }

            const unwrapped = unwrapTweetResult(result);

            if (unwrapped.kind === "protected") {
                return { kind: "protected" };
            }

            if (unwrapped.kind !== "ok") {
                return { kind: "unavailable" };
            }

            const tweet = parseGraphqlTweet(unwrapped.tweet, identity, fixupxUrl);

            if (!tweet) {
                return { kind: "unavailable" };
            }

            return { kind: "ok", tweet };
        }
    }

    return { kind: "unavailable" };
}

async function requestTweetResult(
    queryId: string,
    tweetId: string,
    csrfToken: string,
    features: Record<string, boolean>
): Promise<GraphqlResponse | null> {
    const variables = JSON.stringify({
        tweetId,
        withCommunity: false,
        includePromotedContent: false,
        withVoice: false
    });
    const url = `https://x.com/i/api/graphql/${queryId}/TweetResultByRestId`
        + `?variables=${encodeURIComponent(variables)}`
        + `&features=${encodeURIComponent(JSON.stringify(features))}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), X_GRAPHQL_FETCH_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            method: "GET",
            credentials: "include",
            headers: {
                authorization: `Bearer ${X_WEB_BEARER}`,
                accept: "application/json",
                "content-type": "application/json",
                "x-csrf-token": csrfToken,
                "x-twitter-active-user": "yes",
                "x-twitter-auth-type": "OAuth2Session",
                "x-twitter-client-language": "en"
            },
            signal: controller.signal
        });

        let payload: Record<string, unknown> | null = null;

        try {
            const parsed: unknown = await response.json();
            payload = asRecord(parsed);
        } catch {
            payload = null;
        }

        return { status: response.status, payload };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function readGraphqlErrors(payload: Record<string, unknown> | null): string[] {
    const raw = payload?.errors;

    if (!Array.isArray(raw)) {
        return [];
    }

    const messages: string[] = [];

    for (const entry of raw) {
        const message = readString(asRecord(entry)?.message);

        if (message) {
            messages.push(message);
        }
    }

    return messages;
}

function readMissingFeatureNames(errors: string[]): string[] {
    const names = new Set<string>();
    const markers = ["cannot be null:", "missing variables:", "missing variable:"];

    for (const message of errors) {
        for (const marker of markers) {
            const index = message.indexOf(marker);

            if (index < 0) {
                continue;
            }

            const rest = message.slice(index + marker.length);

            for (const token of rest.split(/[\s,'"]+/)) {
                if (/^[a-z0-9_]{3,96}$/.test(token) && token.includes("_")) {
                    names.add(token);
                }
            }
        }
    }

    return Array.from(names);
}

function isQueryIdRejected(status: number, errors: string[]): boolean {
    if (status === 404) {
        return true;
    }

    return errors.some((message) => /query.*not (?:found|fou)/i.test(message)
        || /unknown query/i.test(message)
        || /graphql.*not found/i.test(message));
}

function isProtectedError(errors: string[]): boolean {
    return errors.some((message) => /protected|private|authorized|not allowed to view/i.test(message));
}

function readTweetResult(payload: Record<string, unknown> | null): unknown {
    const data = asRecord(payload?.data);

    if (!data) {
        return null;
    }

    const tweetResult = asRecord(data.tweetResult);

    if (tweetResult && "result" in tweetResult) {
        return tweetResult.result ?? null;
    }

    return data.tweet_result_by_rest_id ?? null;
}

type UnwrappedTweet =
    | { kind: "ok"; tweet: Record<string, unknown> }
    | { kind: "protected" }
    | { kind: "unavailable" };

function unwrapTweetResult(value: unknown): UnwrappedTweet {
    const record = asRecord(value);

    if (!record) {
        return { kind: "unavailable" };
    }

    const typename = readString(record.__typename);

    if (typename === "TweetTombstone") {
        const tombstone = asRecord(record.tombstone);
        const text = readString(asRecord(tombstone?.text)?.text) ?? readString(tombstone?.text) ?? "";

        if (/protected|private|authorized|follow/i.test(text)) {
            return { kind: "protected" };
        }

        return { kind: "unavailable" };
    }

    if (record.tweet && typeof record.tweet === "object") {
        return unwrapTweetResult(record.tweet);
    }

    if (record.legacy || record.core) {
        return { kind: "ok", tweet: record };
    }

    return { kind: "unavailable" };
}

function parseGraphqlTweet(
    tweet: Record<string, unknown>,
    identity: FixupxTweetIdentity,
    fixupxUrl: string
): FetchedTweet | null {
    const legacy = asRecord(tweet.legacy);
    const retweetedResult = asRecord(asRecord(legacy?.retweeted_status_result)?.result);
    let sourceTweet = tweet;
    let isRetweet = false;

    if (retweetedResult) {
        const unwrapped = unwrapTweetResult(retweetedResult);

        if (unwrapped.kind === "ok") {
            sourceTweet = unwrapped.tweet;
            isRetweet = true;
        }
    }

    const author = readAuthor(tweet);
    const sourceAuthor = readAuthor(sourceTweet);
    const sourceLegacy = asRecord(sourceTweet.legacy);
    const body = stripRetweetPrefix(readTweetText(sourceTweet));

    const text = isRetweet
        ? buildSocialPostText({
            body,
            pageName: formatAuthorHandle(sourceAuthor),
            repostedBy: formatAuthorHandle(author),
            authorUrl: profileUrl(sourceAuthor.screenName),
            authorStyle: SocialCaptionAuthorStyle.HANDLE
        })
        : buildSocialPostText({
            body: readTweetText(tweet),
            pageName: formatAuthorHandle(author),
            authorUrl: profileUrl(author.screenName),
            authorStyle: SocialCaptionAuthorStyle.HANDLE
        });

    const restId = readString(sourceTweet.rest_id) ?? readString(tweet.rest_id) ?? identity.statusId;
    const statusAuthor = author.screenName ?? identity.username;

    return {
        fixupxUrl,
        originalUrl: `https://x.com/${statusAuthor}/status/${restId}`,
        text,
        media: extractGraphqlMedia(sourceLegacy ?? legacy)
    };
}

interface GraphqlAuthor {
    screenName?: string;
    displayName?: string;
}

function readAuthor(tweet: Record<string, unknown>): GraphqlAuthor {
    const core = asRecord(tweet.core);
    const userResult = asRecord(asRecord(core?.user_results)?.result);
    const legacy = asRecord(userResult?.legacy);
    const userCore = asRecord(userResult?.core);

    return {
        screenName: readString(legacy?.screen_name) ?? readString(userCore?.screen_name),
        displayName: readString(legacy?.name) ?? readString(userCore?.name)
    };
}

function readTweetText(tweet: Record<string, unknown>): string {
    const noteResult = asRecord(asRecord(asRecord(tweet.note_tweet)?.note_tweet_results)?.result);
    const noteText = readString(noteResult?.text);

    if (noteText) {
        return noteText;
    }

    return readString(asRecord(tweet.legacy)?.full_text) ?? "";
}

function extractGraphqlMedia(legacy: Record<string, unknown> | null): TweetMediaItem[] {
    const entities = asRecord(legacy?.extended_entities) ?? asRecord(legacy?.entities);
    const media = entities?.media;
    const items: TweetMediaItem[] = [];

    if (!Array.isArray(media)) {
        return items;
    }

    for (const entry of media) {
        const item = asRecord(entry);

        if (!item) {
            continue;
        }

        const type = readString(item.type);

        if (type === "photo") {
            const url = readString(item.media_url_https) ?? readString(item.media_url);

            if (url) {
                items.push({ kind: "photo", url: preferTwitterLargeMediaUrl(url) });
            }

            continue;
        }

        if (type !== "video" && type !== "animated_gif") {
            continue;
        }

        const videoInfo = asRecord(item.video_info);
        const rawVariants = Array.isArray(videoInfo?.variants) ? videoInfo.variants : [];
        const formats = rawVariants
            .map(asRecord)
            .filter((variant): variant is Record<string, unknown> => variant !== null)
            .filter((variant) => readString(variant.content_type) === "video/mp4" && Boolean(readString(variant.url)))
            .map((variant) => ({
                url: readString(variant.url),
                bitrate: typeof variant.bitrate === "number" ? variant.bitrate : 0,
                container: "mp4"
            }));
        const durationMillis = typeof videoInfo?.duration_millis === "number" ? videoInfo.duration_millis : 0;
        const url = pickTelegramSafeVideoUrl({
            duration: durationMillis / 1000,
            formats
        }) ?? formats[0]?.url;

        if (!url) {
            continue;
        }

        items.push({ kind: type === "animated_gif" ? "gif" : "video", url });
    }

    return items;
}

function formatAuthorHandle(author: GraphqlAuthor): string | undefined {
    if (author.screenName) {
        return `@${author.screenName}`;
    }

    return author.displayName ?? undefined;
}

function profileUrl(screenName: string | undefined): string | undefined {
    return screenName ? `https://x.com/${encodeURIComponent(screenName)}` : undefined;
}

function stripRetweetPrefix(text: string): string {
    return text.replace(/^RT\s+@\w+:\s*/i, "").trim();
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function readString(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}
