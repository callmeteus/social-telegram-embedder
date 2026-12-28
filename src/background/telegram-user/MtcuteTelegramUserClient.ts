import { getExtensionUrl, getExtensionManifest } from "../../core/extension/BrowserApi";
import {
    Chat,
    Dialog,
    IdbStorage,
    InputMedia,
    TelegramClient,
    User,
    WebCryptoProvider,
    type Message,
    type Peer,
    type RawUpdateInfo,
    type TextWithEntities,
    type tl
} from "@mtcute/web";
import { albumCaptionAboveParams, singleMediaCaptionAboveParams } from "./CaptionAboveParams";
import { FORUM_TOPICS_PAGE_SIZE, iterateForumTopics, mapForumTopicToEntry, type ForumTopicGroup } from "./ForumTopics";
import { sentAnimationDocument } from "./SavedGifs";
import { t } from "../../core/i18n/I18n";
import { LegacyAccountConnectionId } from "../../core/storage/Connections";
import { toTelegramStickerArea } from "../../core/publish/StoryStickerPlacement";
import { PublishPrivacy, type StorySticker } from "../../core/types/Publish";
import type { TelegramStoryOptions } from "../../core/telegram-user/TelegramUserClient";
import type { TelegramApiCredentials } from "../../core/telegram-user/Credentials";
import {
    DialogListActionType,
    TelegramFolderColorById,
    canPostToPeer,
    resolvePeerKind,
    type DialogListAction,
    type TelegramDialogEntry,
    type TelegramFolder,
    type TelegramPeerFacts
} from "../../core/telegram-user/Dialogs";
import { isSessionRevokedError } from "../../core/telegram-user/Errors";
import { guessMimeFromFileName } from "../../core/telegram/TelegramFileUtils";
import { TelegramPeerKind } from "../../core/types/DestinationRef";
import type { FormattedText } from "../../core/telegram-user/FormattedText";
import type { TelegramUserAccount } from "../../core/telegram-user/SessionTypes";
import { runWithStallGuard } from "../../core/telegram-user/StallGuard";
import type {
    OutgoingMediaFile,
    QrLoginParams,
    TelegramUserClient,
    UploadProgressCallback
} from "../../core/telegram-user/TelegramUserClient";

/**
 * IndexedDB database holding the auth key and peer cache of the first (pre-v4) account.
 *
 * @returns Text value.
 */
export const TelegramUserDatabaseName = "x2tg-telegram-user";

/**
 * IndexedDB database of one account connection. The account migrated from a single-account
 * config keeps the original database so it stays logged in.
 *
 * @param connectionId — Connection identifier.
 * @returns Text value.
 */
export function getTelegramUserDatabaseName(connectionId: string): string {
    return connectionId === LegacyAccountConnectionId ? TelegramUserDatabaseName : `${TelegramUserDatabaseName}-${connectionId}`;
}

/**
 * WASM shipped next to background.js by the build.
 */
const MTCUTE_WASM_FILE = "mtcute.wasm";

/**
 * Below the 30 s service worker idle limit; WebSocket traffic keeps the worker alive (Chrome 116+).
 */
const PING_INTERVAL_MS = 20_000;

/**
 * Longest gap without upload progress (or server reply) before a send is cancelled.
 */
const SEND_IDLE_TIMEOUT_MS = 60_000;

const DIALOG_PAGE_SIZE = 100;
const PEER_REFRESH_UPDATES = new Set(["updateChannel", "updateChat", "updateFolderPeers"]);
const PIN_UPDATES = new Set(["updateDialogPinned", "updatePinnedDialogs"]);

/**
 * Dialog placement known from the last load, reused when updates only carry the peer.
 */
interface DialogPlacement {
    isPinned: boolean;
    pinnedRank?: number;
    isArchived: boolean;
    lastMessageAt: number;
    folderIds?: number[];
}

/**
 * A loaded folder and the test that tells whether a dialog belongs to it.
 */
interface FolderMatcher {
    folder: TelegramFolder;
    includes: (dialog: Dialog) => boolean;
}

/**
 * mtcute send option that routes a message into a forum topic.
 */
function threadParams(topicId?: number): { threadId?: number } {
    return topicId === undefined ? {} : { threadId: topicId };
}

/**
 * mtcute-backed {@link TelegramUserClient}. The only module that imports mtcute,
 * so it must never be reached from content scripts or the options page.
 */
export class MtcuteTelegramUserClient implements TelegramUserClient {
    private readonly client: TelegramClient;
    private readonly dialogListeners = new Set<(action: DialogListAction) => void>();
    private readonly placements = new Map<number, DialogPlacement>();
    private folderMatchers: FolderMatcher[] = [];
    private updatesStarted = false;

    /**
     * Creates a client for one Telegram account connection.
     *
     * @param credentials — Credentials.
     * @param databaseName — Database Name.
     */
    public constructor(credentials: TelegramApiCredentials, databaseName: string) {
        this.client = new TelegramClient({
            apiId: credentials.apiId,
            apiHash: credentials.apiHash,
            storage: new IdbStorage(databaseName),
            crypto: new WebCryptoProvider({ wasmInput: getExtensionUrl(MTCUTE_WASM_FILE) }),

            initConnectionOptions: {
                deviceModel: "Chrome",
                appVersion: getExtensionManifest().version
            },

            network: {
                pingInterval: PING_INTERVAL_MS
            }
        });

        this.client.onNewMessage.add((message) => {
            this.handleNewMessage(message);
        });

        this.client.onRawUpdate.add((info) => {
            this.handleRawUpdate(info);
        });
    }

    /**
     * Connects the underlying mtcute client, restoring the saved session when present.
     */
    public async connect(): Promise<void> {
        await this.client.connect();
    }

    /**
     * Disconnects and releases the underlying client.
     */
    public async destroy(): Promise<void> {
        this.dialogListeners.clear();
        await this.client.destroy();
    }

    /**
     * Returns the authorized account verified against the server, or null.
     *
     * @returns Resolves with the value, or null when unavailable.
     */
    public async getAuthorizedAccount(): Promise<TelegramUserAccount | null> {
        const self = await this.client.storage.self.fetch();

        if (!self) {
            return null;
        }

        return mapAccount(await this.client.getMe());
    }

    /**
     * Starts receiving updates that keep the dialog list fresh.
     */
    public async startUpdates(): Promise<void> {
        if (this.updatesStarted) {
            return;
        }

        this.updatesStarted = true;
        await this.client.startUpdatesLoop();
    }

    /**
     * Runs the QR login flow until the account is authorized.
     *
     * @param params — Parameters for the operation.
     * @returns Resolves with the result.
     */
    public async signInQr(params: QrLoginParams): Promise<TelegramUserAccount> {
        const user = await this.client.signInQr({
            abortSignal: params.signal,
            onUrlUpdated: (url, expires) => params.onUrl(url, expires),
            onQrScanned: () => params.onScanned(),
            password: () => params.password(),
            invalidPasswordCallback: () => params.onInvalidPassword()
        });

        return mapAccount(user);
    }

    /**
     * Returns the hint for the account two-step password, when present.
     *
     * @returns Resolves with the value, or null when unavailable.
     */
    public async getPasswordHint(): Promise<string | null> {
        return this.client.getPasswordHint();
    }

    /**
     * Sends the login code to the phone number.
     *
     * @param phone — Phone number with country code.
     * @returns The result.
     */
    public async sendCode(phone: string): Promise<{ phoneCodeHash: string } | { account: TelegramUserAccount }> {
        const result = await this.client.sendCode({ phone });

        if (result instanceof User) {
            return { account: mapAccount(result) };
        }

        return { phoneCodeHash: result.phoneCodeHash };
    }

    /**
     * Signs in with the phone code, or reports that the two-step password is needed.
     *
     * @param phone — Phone number with country code.
     * @param phoneCodeHash — Hash returned when the code was sent.
     * @param code — Login code from Telegram.
     * @returns Resolves with the result.
     */
    public async signIn(phone: string, phoneCodeHash: string, code: string): Promise<TelegramUserAccount> {
        return mapAccount(await this.client.signIn({ phone, phoneCodeHash, phoneCode: code }));
    }

    /**
     * Completes the login with the two-step verification password.
     *
     * @param password — Password.
     * @returns Resolves with the result.
     */
    public async checkPassword(password: string): Promise<TelegramUserAccount> {
        return mapAccount(await this.client.checkPassword(password));
    }

    /**
     * Ends the session on the server and wipes the local data.
     */
    public async logOut(): Promise<void> {
        await this.client.logOut();
    }

    /**
     * Loads the account chat folders used by the picker.
     *
     * @returns Resolves with matching items.
     */
    public async loadFolders(): Promise<TelegramFolder[]> {
        const result = await this.client.getFolders();
        const tagsEnabled = Boolean(result.tagsEnabled);
        const selfId = (await this.client.storage.self.fetch())?.userId;

        this.folderMatchers = result.filters
            .filter((raw): raw is tl.RawDialogFilter | tl.RawDialogFilterChatlist => raw._ !== "dialogFilterDefault")
            .map((raw) => createFolderMatcher(raw, tagsEnabled, selfId));

        return this.folderMatchers.map((matcher) => matcher.folder);
    }

    /**
     * Streams the dialogs the account can post to, page by page.
     *
     * @param onPage — Called for each loaded page.
     */
    public async loadDialogs(onPage: (entries: TelegramDialogEntry[]) => void): Promise<void> {
        let page: TelegramDialogEntry[] = [];
        let pinnedRank = 0;
        let inFolders = 0;
        const folderTotals = new Map<number, { total: number; postable: number }>();
        const forumGroups: ForumTopicGroup[] = [];

        for await (const dialog of this.client.iterDialogs({ archived: "keep", chunkSize: DIALOG_PAGE_SIZE })) {
            const placement: DialogPlacement = {
                isPinned: dialog.isPinned,
                pinnedRank: dialog.isPinned ? pinnedRank++ : undefined,
                isArchived: dialog.isArchived,
                lastMessageAt: dialog.lastMessage?.date.getTime() ?? 0,
                folderIds: this.matchFolders(dialog)
            };
            const entry = mapPeerToEntry(dialog.peer, placement);

            this.placements.set(dialog.peer.id, placement);

            for (const folderId of placement.folderIds ?? []) {
                const totals = folderTotals.get(folderId) ?? { total: 0, postable: 0 };

                totals.total++;
                totals.postable += entry?.canPost ? 1 : 0;
                folderTotals.set(folderId, totals);
            }

            if (entry?.canPost) {
                page.push(entry);
                inFolders += placement.folderIds && placement.folderIds.length > 0 ? 1 : 0;

                // Forum groups and bots with threaded private chats both expose topics.
                const isForumGroup = dialog.peer instanceof Chat && dialog.peer.isForum;
                const isThreadedBot = dialog.peer instanceof User && dialog.peer.isBotWithForumView;

                if (isForumGroup || isThreadedBot) {
                    forumGroups.push({
                        peerId: entry.peerId,
                        title: entry.title,
                        kind: entry.kind,
                        isArchived: placement.isArchived,
                        folderIds: placement.folderIds
                    });
                }
            }

            if (page.length >= DIALOG_PAGE_SIZE) {
                onPage(page);
                page = [];
            }
        }

        console.debug("[telegram-user] %d chats matched %d folders", inFolders, this.folderMatchers.length);

        for (const matcher of this.folderMatchers) {
            const totals = folderTotals.get(matcher.folder.id) ?? { total: 0, postable: 0 };

            console.debug(
                "[telegram-user] folder \"%s\": %d chats, %d accept posts from this account",
                matcher.folder.title,
                totals.total,
                totals.postable
            );
        }
        for (const group of forumGroups) {
            try {
                const peer = await this.client.resolvePeer(group.peerId);
                let topicCount = 0;

                for await (const topic of iterateForumTopics((offset) => this.client.call({
                    _: "messages.getForumTopics",
                    peer,
                    offsetDate: offset?.date ?? 0,
                    offsetId: offset?.id ?? 0,
                    offsetTopic: offset?.topic ?? 0,
                    limit: FORUM_TOPICS_PAGE_SIZE
                }))) {
                    if (topic.closed) {
                        continue;
                    }

                    topicCount++;
                    page.push(mapForumTopicToEntry(topic, group));

                    if (page.length >= DIALOG_PAGE_SIZE) {
                        onPage(page);
                        page = [];
                    }
                }

                console.debug("[telegram-user] %d topics of %d loaded", topicCount, group.peerId);
            } catch (err) {
                console.debug("[telegram-user] topics of %d could not be loaded: %O", group.peerId, err);
            }
        }

        onPage(page);
    }

    /**
     * Searches peers by title or username.
     *
     * @param query — Search query.
     * @param limit — Maximum number of results.
     * @returns Resolves with matching items.
     */
    public async searchPeers(query: string, limit: number): Promise<TelegramDialogEntry[]> {
        const found = await this.client.call({ _: "contacts.search", q: query, limit });
        const users = new Map(found.users.map((user) => [user.id, user]));
        const chats = new Map(found.chats.map((chat) => [chat.id, chat]));
        const entries: TelegramDialogEntry[] = [];

        for (const peer of [...found.myResults, ...found.results]) {
            const resolved = resolveFoundPeer(peer, users, chats);
            const entry = resolved ? mapPeerToEntry(resolved, this.placementFor(resolved.id)) : null;

            if (entry?.canPost) {
                entries.push(entry);
            }
        }

        return entries;
    }

    /**
     * Returns the peer profile photo as JPEG bytes, or null.
     *
     * @param peerId — Peer identifier.
     * @returns Resolves with the value, or null when unavailable.
     */
    public async getAvatar(peerId: number): Promise<Uint8Array | null> {
        const peer = await this.client.getPeer(peerId);
        const photo = peer.photo;

        if (!photo) {
            return null;
        }

        return this.client.downloadAsBuffer(photo.small);
    }

    /**
     * Subscribes to dialog list actions and returns the unsubscribe function.
     *
     * @param listener — Receives each dialog list action.
     * @returns Unsubscribe function.
     */
    public onDialogAction(listener: (action: DialogListAction) => void): () => void {
        this.dialogListeners.add(listener);

        return () => {
            this.dialogListeners.delete(listener);
        };
    }

    /**
     * Subscribes to session revocation and returns the unsubscribe function.
     *
     * @param listener — Called when the session is revoked.
     * @returns Unsubscribe function.
     */
    public onSessionRevoked(listener: () => void): () => void {
        const handler = (err: Error): void => {
            if (isSessionRevokedError(err)) {
                listener();
            }
        };

        this.client.onError.add(handler);

        return () => {
            this.client.onError.remove(handler);
        };
    }

    /**
     * Sends a text message to a peer, optionally inside a forum topic.
     *
     * @param peerId — Peer identifier.
     * @param text — Text to process.
     * @param topicId — Topic Id.
     */
    public async sendText(peerId: number, text: FormattedText, topicId?: number): Promise<void> {
        await runWithStallGuard(async (abortSignal) => {
            await this.client.sendText(peerId, toTextWithEntities(text), {
                abortSignal,
                ...threadParams(topicId)
            });
        }, SEND_IDLE_TIMEOUT_MS);
    }

    /**
     * Sends one media item with an optional caption.
     *
     * @param peerId — Peer identifier.
     * @param file — File chosen by the user.
     * @param caption — Caption.
     * @param onProgress — Progress callback.
     * @param topicId — Topic Id.
     * @param hasSpoiler — Has Spoiler.
     * @param captionAbove — Caption Above.
     */
    public async sendMedia(
        peerId: number,
        file: OutgoingMediaFile,
        caption?: FormattedText,
        onProgress?: UploadProgressCallback,
        topicId?: number,
        hasSpoiler?: boolean,
        captionAbove?: boolean
    ): Promise<void> {
        console.debug("[telegram-user] sending %s (%d bytes) to %d", file.kind, file.blob.size, peerId);

        let sentAnimation: tl.RawInputDocument | null = null;

        await runWithStallGuard(async (abortSignal, touch) => {
            const sent = await this.client.sendMedia(peerId, toInputMedia(file, caption, false, hasSpoiler), {
                abortSignal,
                progressCallback: (uploaded, total) => {
                    touch();
                    logUploadProgress(0, uploaded, total);
                    onProgress?.(uploaded, total);
                },
                ...threadParams(topicId),
                ...singleMediaCaptionAboveParams(captionAbove)
            });

            sentAnimation = sentAnimationDocument(file.kind, sent.raw);
        }, SEND_IDLE_TIMEOUT_MS);

        if (sentAnimation) {
            await this.unsaveSentAnimation(sentAnimation);
        }

        console.debug("[telegram-user] sent %s to %d", file.kind, peerId);
    }

    /**
     * Removes a GIF just uploaded by the account from the saved GIFs list shown in Telegram's GIF picker.
     *
     * @param document — Input document of the sent animation.
     */
    private async unsaveSentAnimation(document: tl.RawInputDocument): Promise<void> {
        try {
            await this.client.call({
                _: "messages.saveGif",
                id: document,
                unsave: true
            });
            console.debug("[telegram-user] sent GIF removed from saved GIFs");
        } catch (err) {
            console.debug("[telegram-user] sent GIF could not be removed from saved GIFs: %O", err);
        }
    }

    /**
     * Sends an album with the caption on the first item.
     *
     * @param peerId — Peer identifier.
     * @param files — Files.
     * @param caption — Caption.
     */
    public async sendMediaGroup(
        peerId: number,
        files: OutgoingMediaFile[],
        caption?: FormattedText,
        onProgress?: (index: number, uploaded: number, total: number) => void,
        topicId?: number,
        hasSpoiler?: boolean,
        captionAbove?: boolean
    ): Promise<void> {
        const medias = files.map((file, index) => toInputMedia(file, index === 0 ? caption : undefined, true, hasSpoiler));

        console.debug("[telegram-user] sending album of %d files to %d", files.length, peerId);

        await runWithStallGuard(async (abortSignal, touch) => {
            await this.client.sendMediaGroup(peerId, medias, {
                abortSignal,
                progressCallback: (index, uploaded, total) => {
                    touch();
                    logUploadProgress(index, uploaded, total);
                    onProgress?.(index, uploaded, total);
                },
                ...threadParams(topicId),
                ...albumCaptionAboveParams(captionAbove)
            });
        }, SEND_IDLE_TIMEOUT_MS);

        console.debug("[telegram-user] sent album to %d", peerId);
    }

    /**
     * Posts a story as the account or as one of its channels, with audience and stickers.
     *
     * @param file — File chosen by the user.
     * @param caption — Caption.
     * @param options — Options for the operation.
     */
    public async sendStory(
        file: OutgoingMediaFile,
        caption?: FormattedText,
        options: TelegramStoryOptions = {}
    ): Promise<void> {
        const media = toInputMedia(file, caption, false, false);
        const privacyRules = [privacyRuleFor(options.privacy)];
        const interactiveElements = (options.stickers ?? [])
            .map(toMediaArea)
            .filter((area): area is tl.TypeMediaArea => area !== null);

        console.debug("[telegram-user] sending story (%d bytes, %d stickers)", file.blob.size, interactiveElements.length);

        await runWithStallGuard(async () => {
            await this.client.sendStory({
                ...(options.peerId ? { peer: options.peerId } : {}),
                media,
                privacyRules,
                interactiveElements
            });
        }, SEND_IDLE_TIMEOUT_MS);

        console.debug("[telegram-user] story sent");
    }

    private matchFolders(dialog: Dialog): number[] {
        return this.folderMatchers.filter((matcher) => matcher.includes(dialog)).map((matcher) => matcher.folder.id);
    }

    private placementFor(peerId: number): DialogPlacement {
        return this.placements.get(peerId) ?? { isPinned: false, isArchived: false, lastMessageAt: 0 };
    }

    private emit(action: DialogListAction): void {
        for (const listener of this.dialogListeners) {
            listener(action);
        }
    }

    private handleNewMessage(message: Message): void {
        const peer = message.chat;
        const placement = { ...this.placementFor(peer.id), lastMessageAt: message.date.getTime() };
        const entry = mapPeerToEntry(peer, placement);

        this.placements.set(peer.id, placement);

        if (!entry) {
            return;
        }

        this.emit(entry.canPost
            ? { type: DialogListActionType.UPSERT, entry }
            : { type: DialogListActionType.REMOVE, peerId: entry.peerId });
    }

    private handleRawUpdate(info: RawUpdateInfo): void {
        const update = info.update;

        if (PIN_UPDATES.has(update._)) {
            void this.refreshPinned().catch((err: unknown) => {
                console.debug("[telegram-user] pinned refresh failed: %O", err);
            });
            return;
        }

        if (!PEER_REFRESH_UPDATES.has(update._)) {
            return;
        }

        for (const peerId of collectUpdatePeerIds(update)) {
            void this.refreshPeer(peerId).catch((err: unknown) => {
                console.debug("[telegram-user] peer refresh failed: %O", err);
            });
        }
    }

    private async refreshPeer(peerId: number): Promise<void> {
        const [dialog] = await this.client.getPeerDialogs(peerId).catch(() => [null]);

        if (!dialog) {
            this.placements.delete(peerId);
            this.emit({ type: DialogListActionType.REMOVE, peerId });
            return;
        }

        const previous = this.placementFor(peerId);
        const placement: DialogPlacement = {
            isPinned: dialog.isPinned,
            pinnedRank: dialog.isPinned ? previous.pinnedRank : undefined,
            isArchived: dialog.isArchived,
            lastMessageAt: Math.max(previous.lastMessageAt, dialog.lastMessage?.date.getTime() ?? 0),
            folderIds: this.matchFolders(dialog)
        };
        const entry = mapPeerToEntry(dialog.peer, placement);

        this.placements.set(peerId, placement);

        this.emit(entry?.canPost
            ? { type: DialogListActionType.UPSERT, entry }
            : { type: DialogListActionType.REMOVE, peerId });
    }

    private async refreshPinned(): Promise<void> {
        const pinnedNow = new Set<number>();
        let pinnedRank = 0;

        for await (const dialog of this.client.iterDialogs({ pinned: "only", archived: "keep" })) {
            const previous = this.placementFor(dialog.peer.id);
            const placement: DialogPlacement = { ...previous, isPinned: true, pinnedRank: pinnedRank++, folderIds: this.matchFolders(dialog) };
            const entry = mapPeerToEntry(dialog.peer, placement);

            pinnedNow.add(dialog.peer.id);
            this.placements.set(dialog.peer.id, placement);

            if (entry?.canPost) {
                this.emit({ type: DialogListActionType.UPSERT, entry });
            }
        }

        for (const [peerId, placement] of this.placements) {
            if (placement.isPinned && !pinnedNow.has(peerId)) {
                this.placements.set(peerId, { ...placement, isPinned: false, pinnedRank: undefined });
                void this.refreshPeer(peerId);
            }
        }
    }
}

/**
 * Deletes a local session database (auth key and cached peers).
 *
 * @param databaseName — Database Name.
 */
export function wipeTelegramUserDatabase(databaseName: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(databaseName);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error("[telegram-user] failed to delete session database"));
        request.onblocked = () => resolve();
    });
}

function mapAccount(user: User): TelegramUserAccount {
    return {
        id: user.id,
        displayName: user.displayName,
        username: user.username ?? undefined
    };
}

function toPeerFacts(peer: Peer): TelegramPeerFacts {
    if (peer.type === "user") {
        return { type: "user", isBot: peer.isBot, isDeleted: peer.isDeleted };
    }

    const ownCanSend = peer.permissions?.canSendMessages ?? true;
    const defaultCanSend = peer.defaultPermissions?.canSendMessages ?? true;

    return {
        type: "chat",
        chatType: peer.chatType,
        isCreator: peer.isCreator,
        isAdmin: peer.isAdmin,
        canPostAsAdmin: Boolean(peer.adminRights?.postMessages),
        isBanned: peer.isBanned,
        isMember: peer.isMember,
        canSendMessages: ownCanSend && defaultCanSend
    };
}

function mapPeerToEntry(peer: Peer, placement: DialogPlacement): TelegramDialogEntry | null {
    const facts = toPeerFacts(peer);
    const kind = resolvePeerKind(facts);

    if (!kind) {
        return null;
    }

    const isSelf = peer.type === "user" && peer.isSelf;

    return {
        peerId: peer.id,
        kind,
        title: isSelf ? t("tgUserSavedMessages") : peer.displayName,
        username: peer.username ?? undefined,
        canPost: canPostToPeer(facts),
        isPinned: placement.isPinned,
        pinnedRank: placement.pinnedRank,
        isArchived: placement.isArchived,
        lastMessageAt: placement.lastMessageAt,
        hasAvatar: Boolean(peer.photo),
        folderIds: placement.folderIds
    };
}

/**
 * Builds the membership test of a folder. Folder-pinned chats live only in `pinnedPeers`, so
 * they are matched explicitly; "Saved Messages" (`inputPeerSelf`) is swapped for the account's
 * own user id because mtcute cannot mark it.
 */
function createFolderMatcher(raw: tl.RawDialogFilter | tl.RawDialogFilterChatlist, tagsEnabled: boolean, selfId: number | undefined): FolderMatcher {
    const tagColor = tagsEnabled && raw.color !== undefined ? TelegramFolderColorById[raw.color] : undefined;
    const folder: TelegramFolder = { id: raw.id, title: raw.title.text, tagColor };
    const toMarkable = (peers: tl.TypeInputPeer[]): tl.TypeInputPeer[] => peers.flatMap((peer) => {
        if (peer._ === "inputPeerSelf") {
            return selfId === undefined ? [] : [{ _: "inputPeerUser", userId: selfId } as tl.TypeInputPeer];
        }

        return peer._ === "inputPeerEmpty" ? [] : [peer];
    });
    const pinnedPeers = toMarkable(raw.pinnedPeers);
    const normalized = raw._ === "dialogFilter"
        ? { ...raw, pinnedPeers, includePeers: toMarkable(raw.includePeers), excludePeers: toMarkable(raw.excludePeers) }
        : { ...raw, pinnedPeers, includePeers: toMarkable(raw.includePeers) };

    try {
        const pinnedIds = new Set(pinnedPeers.map((peer) => markInputPeerId(peer)));
        const matches = Dialog.filterFolder(normalized, false);

        return { folder, includes: (dialog) => pinnedIds.has(dialog.peer.id) || matches(dialog) };
    } catch (err) {
        console.debug("[telegram-user] folder %d has peers that cannot be matched: %O", raw.id, err);
        return { folder, includes: () => false };
    }
}

function markInputPeerId(peer: tl.TypeInputPeer): number | null {
    if (peer._ === "inputPeerUser" || peer._ === "inputPeerUserFromMessage") {
        return peer.userId;
    }

    if (peer._ === "inputPeerChat") {
        return -peer.chatId;
    }

    if (peer._ === "inputPeerChannel" || peer._ === "inputPeerChannelFromMessage") {
        return -1_000_000_000_000 - peer.channelId;
    }

    return null;
}

function resolveFoundPeer(
    peer: tl.TypePeer,
    users: Map<number, tl.TypeUser>,
    chats: Map<number, tl.TypeChat>
): Peer | null {
    if (peer._ === "peerUser") {
        const raw = users.get(peer.userId);
        return raw ? new User(raw) : null;
    }

    const raw = chats.get(peer._ === "peerChat" ? peer.chatId : peer.channelId);

    return raw ? new Chat(raw) : null;
}

function collectUpdatePeerIds(update: tl.TypeUpdate): number[] {
    if (update._ === "updateChannel") {
        return [-1_000_000_000_000 - update.channelId];
    }

    if (update._ === "updateChat") {
        return [-update.chatId];
    }

    if (update._ === "updateFolderPeers") {
        return update.folderPeers.map((folderPeer) => markPeerId(folderPeer.peer));
    }

    return [];
}

function markPeerId(peer: tl.TypePeer): number {
    if (peer._ === "peerUser") {
        return peer.userId;
    }

    if (peer._ === "peerChat") {
        return -peer.chatId;
    }

    return -1_000_000_000_000 - peer.channelId;
}

function logUploadProgress(index: number, uploaded: number, total: number): void {
    if (uploaded === total || uploaded === 0) {
        console.debug("[telegram-user] upload file %d: %d/%d bytes", index, uploaded, total);
    }
}

function toTextWithEntities(text: FormattedText): TextWithEntities {
    const entities: TextWithEntities["entities"] = [
        ...text.bold.map((range) => ({ _: "messageEntityBold" as const, offset: range.offset, length: range.length })),
        ...(text.italic ?? []).map((range) => ({ _: "messageEntityItalic" as const, offset: range.offset, length: range.length })),
        ...(text.underline ?? []).map((range) => ({ _: "messageEntityUnderline" as const, offset: range.offset, length: range.length })),
        ...(text.strike ?? []).map((range) => ({ _: "messageEntityStrike" as const, offset: range.offset, length: range.length })),
        ...(text.spoiler ?? []).map((range) => ({ _: "messageEntitySpoiler" as const, offset: range.offset, length: range.length })),
        ...(text.code ?? []).map((range) => ({ _: "messageEntityCode" as const, offset: range.offset, length: range.length })),
        ...(text.pre ?? []).map((range) => ({ _: "messageEntityPre" as const, offset: range.offset, length: range.length, language: "" })),
        ...(text.blockquote ?? []).map((range) => ({ _: "messageEntityBlockquote" as const, offset: range.offset, length: range.length })),
        ...(text.links ?? []).map((range) => ({ _: "messageEntityTextUrl" as const, offset: range.offset, length: range.length, url: range.url }))
    ];

    return {
        text: text.text,
        entities
    };
}

/**
 * Derives the upload MIME from the file name extension when the blob carries none.
 * Telegram rejects photo uploads with generic MIME types such as
 * application/octet-stream (PHOTO_EXT_INVALID), which Bluesky CDN downloads
 * can produce when the response has no content type.
 */
function uploadMimeFor(file: OutgoingMediaFile): string | undefined {
    return file.blob.type || guessMimeFromFileName(file.fileName);
}

function toInputMedia(file: OutgoingMediaFile, caption: FormattedText | undefined, inAlbum: boolean, hasSpoiler?: boolean) {
    const params = {
        caption: caption ? toTextWithEntities(caption) : undefined,
        fileName: file.fileName,
        fileMime: uploadMimeFor(file),
        fileSize: file.blob.size,
        spoiler: hasSpoiler === true
    };

    if (file.kind === "photo") {
        return InputMedia.photo(file.blob, params);
    }

    if (file.kind === "gif" && !inAlbum) {
        return InputMedia.animation(file.blob, params);
    }

    return InputMedia.video(file.blob, { ...params, supportsStreaming: true });
}

/**
 * Maps the composer audience to a Telegram privacy rule.
 */
function privacyRuleFor(privacy?: PublishPrivacy): tl.TypeInputPrivacyRule {
    if (privacy === PublishPrivacy.CONTACTS) {
        return { _: "inputPrivacyValueAllowContacts" };
    }

    if (privacy === PublishPrivacy.CLOSE_FRIENDS) {
        return { _: "inputPrivacyValueAllowCloseFriends" };
    }

    return { _: "inputPrivacyValueAllowAll" };
}

/**
 * Converts a composer sticker into a Telegram URL media area.
 */
function toMediaArea(sticker: StorySticker): tl.TypeMediaArea | null {
    const area = toTelegramStickerArea(sticker);

    if (!area || area.kind !== "url") {
        return null;
    }

    return {
        _: "mediaAreaUrl",
        coordinates: {
            _: "mediaAreaCoordinates",
            x: area.x,
            y: area.y,
            w: area.w,
            h: area.h,
            rotation: area.rotation,
            radius: area.radius
        },
        url: area.url
    };
}
