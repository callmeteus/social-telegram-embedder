/** Bluesky content script and media host permissions. */
export const bskyPlatformManifest = {
    matches: [
        "https://bsky.app/*"
    ],
    hostPermissions: [
        "https://bsky.app/*",
        "https://public.api.bsky.app/*",
        "https://cdn.bsky.app/*",
        "https://video.bsky.app/*"
    ]
};
