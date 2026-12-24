import type { PointerEvent as ReactPointerEvent } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import type {
    RailGithubInlineCommentSide,
    RailGithubPullRequestDiscussionItem,
} from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';
import { updatedLabel } from '@/components/shell/pull-requests/helpers';

export function EmptyLineNumber() {
    return (
        <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
    );
}

export function PullRequestDiscussionList({
    kind,
    items,
    isLoading,
    errorMessage,
}: {
    kind: RailGithubPullRequestDiscussionItem['kind'];
    items: RailGithubPullRequestDiscussionItem[];
    isLoading: boolean;
    errorMessage: string | null;
}) {
    const visibleItems = items.filter((item) => item.kind === kind);
    const titleKey =
        kind === 'review' ? 'github_pr.reviews' : 'github_pr.comments';
    const emptyKey =
        kind === 'review'
            ? 'github_pr.reviews_empty'
            : 'github_pr.comments_empty';

    return (
        <section
            aria-label={t(titleKey)}
            className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border border-border bg-background/30"
        >
            <h3 className="flex items-center border-b border-border px-3 py-2 text-xs font-semibold">
                {t(titleKey)}
                <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                    {visibleItems.length}
                </span>
            </h3>
            {isLoading ? (
                <p
                    role="status"
                    className="px-3 py-3 text-xs text-muted-foreground"
                >
                    {t('github_pr.discussion_loading')}
                </p>
            ) : errorMessage !== null ? (
                <p role="alert" className="px-3 py-3 text-xs text-destructive">
                    {errorMessage}
                </p>
            ) : visibleItems.length === 0 ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">
                    {t(emptyKey)}
                </p>
            ) : (
                <ul className="max-h-72 divide-y divide-border overflow-y-auto">
                    {visibleItems.map((item, index) => {
                        const stateLabel =
                            item.state === 'APPROVED'
                                ? t('github_pr.review_mode_approve')
                                : item.state === 'CHANGES_REQUESTED'
                                  ? t('github_pr.review_mode_request_changes')
                                  : item.state === 'COMMENTED'
                                    ? t('github_pr.review_mode_comment')
                                    : item.state;
                        const dateLabel = updatedLabel(item.createdAt);

                        return (
                            <li
                                key={`${item.kind}:${item.author}:${item.createdAt}:${index}`}
                            >
                                <article className="px-3 py-2">
                                    <header className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                        <span className="font-medium">
                                            {item.author ||
                                                t('github_pr.unknown_author')}
                                        </span>
                                        {item.state && (
                                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-muted-foreground">
                                                {stateLabel}
                                            </span>
                                        )}
                                        {dateLabel && (
                                            <time
                                                dateTime={item.createdAt}
                                                className="ml-auto text-muted-foreground"
                                            >
                                                {dateLabel}
                                            </time>
                                        )}
                                    </header>
                                    {item.body && (
                                        <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                                            {item.body}
                                        </p>
                                    )}
                                    {item.path && (
                                        <p className="mt-1 text-[10px] text-muted-foreground">
                                            <code>
                                                {item.path}
                                                {item.line
                                                    ? `:${item.line}`
                                                    : ''}
                                            </code>
                                        </p>
                                    )}
                                    {item.url?.startsWith(
                                        'https://github.com/',
                                    ) && (
                                        <a
                                            href={item.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="mt-1 inline-flex text-[10px] text-primary hover:underline"
                                        >
                                            {t('github_pr.open_on_github')}
                                        </a>
                                    )}
                                </article>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

export function PullRequestInlineComments({
    items,
}: {
    items: RailGithubPullRequestDiscussionItem[];
}) {
    if (items.length === 0) return null;

    return (
        <div
            aria-label={t('github_pr.comments')}
            role="list"
            className="space-y-2 bg-card/40 px-3 py-2 font-sans"
        >
            {items.map((item, index) => {
                const dateLabel = updatedLabel(item.createdAt);

                return (
                    <article
                        key={`${item.author}:${item.createdAt}:${index}`}
                        role="listitem"
                        className="rounded-md border border-border bg-background/80 px-3 py-2"
                    >
                        <header className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="font-medium">
                                {item.author || t('github_pr.unknown_author')}
                            </span>
                            {dateLabel && (
                                <time
                                    dateTime={item.createdAt}
                                    className="ml-auto text-muted-foreground"
                                >
                                    {dateLabel}
                                </time>
                            )}
                            {item.path && (
                                <code className="w-full truncate text-muted-foreground">
                                    {item.path}
                                    {item.line ? `:${item.line}` : ''}
                                </code>
                            )}
                        </header>
                        {item.body && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                                {item.body}
                            </p>
                        )}
                        {item.url?.startsWith('https://github.com/') && (
                            <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1 inline-flex text-[10px] text-primary hover:underline"
                            >
                                {t('github_pr.open_on_github')}
                            </a>
                        )}
                    </article>
                );
            })}
        </div>
    );
}

export function DiffLineCommentButton({
    line,
    side,
    selected,
    disabled,
    onSelect,
    onPointerDown,
    onPointerEnter,
}: {
    line: number;
    side: RailGithubInlineCommentSide;
    selected: boolean;
    disabled: boolean;
    onSelect: () => void;
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onPointerEnter: () => void;
}) {
    const sideLabel = t(
        side === 'LEFT'
            ? 'github_pr.inline_side_left'
            : 'github_pr.inline_side_right',
    );
    const label = t('github_pr.add_inline_comment_line', {
        line,
        side: sideLabel,
    });

    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={selected}
            disabled={disabled}
            onPointerDown={onPointerDown}
            onPointerEnter={onPointerEnter}
            onClick={onSelect}
            className={`group relative flex h-full w-full select-none items-center justify-end border-r border-border/50 pr-2 text-right text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:hover:text-muted-foreground ${selected ? 'bg-primary/20 text-primary' : ''}`}
        >
            <span className="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0">
                {line}
            </span>
            {!disabled && (
                <MessageSquarePlus
                    aria-hidden="true"
                    className="absolute right-1 top-1/2 size-3 -translate-y-1/2 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                />
            )}
        </button>
    );
}
