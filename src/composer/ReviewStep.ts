import { networkIcon } from "./ChannelIcons";
import { channelBlocked, channelHints, channelPrivacyOptions, destinationKindOf, type ComposerModel } from "./ComposerModel";
import { getPublishChannel } from "../core/publish/PublishChannels";
import { privacyLabelKey } from "../core/publish/PrivacyOptions";
import { t } from "../core/i18n/I18n";
import { PublishChannelId, PublishKind } from "../core/types/Publish";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);

    if (className) {
        node.className = className;
    }

    if (text !== undefined) {
        node.textContent = text;
    }

    return node;
}

/**
 * Review step data.
 */
export interface ReviewStep {
    element: HTMLElement;
    /**
     * True when at least one channel has a blocking hint.
     */
    blocked: boolean;
    /**
     * Number of destinations that would be published.
     */
    destinationCount: number;
}

/**
 * Renders the review step for the visible channels.
 *
 * @param model - Composer model.
 * @param channelIds - Channels to review.
 * @returns The review step and its blocking state.
 */
export function createReviewStep(model: ComposerModel, channelIds: PublishChannelId[]): ReviewStep {
    const section = el("section", "review-step");
    const card = el("div", "review-card");
    const title = el("h2", "review-card__title", t("composerReviewTitle"));

    card.appendChild(title);

    let blocked = false;
    let destinationCount = 0;

    for (const channelId of channelIds) {
        const channel = getPublishChannel(channelId);
        const draft = model.drafts[channelId];
        const row = el("div", "review-row");
        const head = el("div", "review-row__head");
        const name = el("span", "review-row__name");
        const meta = el("span", "review-row__meta");
        const kind = destinationKindOf(model, channelId);
        const privacy = channelPrivacyOptions(channelId, kind).length > 1
            ? t(privacyLabelKey(draft.privacy))
            : t(privacyLabelKey(channelPrivacyOptions(channelId, kind)[0] ?? draft.privacy));

        name.append(networkIcon(channel.network, 14), document.createTextNode(t(channel.labelKey)));

        if (channel.kind === PublishKind.STORY) {
            name.appendChild(el("span", "review-row__story", "Story"));
        }

        meta.textContent = `${draft.selected.length} · ${privacy}`;
        head.append(name, meta);

        const hints = channelHints(model, channelId).filter((hint) => hint.severity === "error");
        const errors = el("div", "review-row__errors");

        for (const hint of hints) {
            errors.appendChild(el("p", "review-row__error", t(hint.messageKey, hint.params)));
        }

        const blockedChannel = channelBlocked(model, channelId);

        blocked = blocked || blockedChannel;
        destinationCount += draft.selected.length;
        row.dataset.blocked = String(blockedChannel);
        row.append(head, ...(blockedChannel ? [errors] : []));
        card.appendChild(row);
    }

    const note = el("p", "review-card__note", t("composerReviewNote"));

    card.appendChild(note);
    section.appendChild(card);

    return { element: section, blocked, destinationCount };
}
