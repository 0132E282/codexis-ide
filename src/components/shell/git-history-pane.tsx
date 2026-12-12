import { Field } from '@/components/form';
import { CommitFiles } from '@/components/shell/git-history-commit-files';
import {
    CommitRow,
    isProfileAuthor,
} from '@/components/shell/git-history-commit-row';
import { Button } from '@/components/ui/button';
import { InputSelect } from '@/components/ui/input-select';
import { t } from '@/lib/i18n';
import { GitBranch, X } from 'lucide-react';
import { useGitHistoryModel } from './use-git-history-model';

export const PAGE_SIZE = 50;
export const OVERSCAN_ROWS = 6;
export const LOAD_MORE_DISTANCE = 400;
export const FILTER_DELAY_MS = 150;

export function GitHistoryPane({
    root,
    filePath,
    onClearFile,
    fullWorkspace = false,
}: {
    root: string | undefined;
    filePath: string | null;
    onClearFile: () => void;
    fullWorkspace?: boolean;
}) {
    const {
        setBranch,
        compare,
        commits,
        hasMore,
        loading,
        loadingMore,
        error,
        filterInput,
        setFilterInput,
        expanded,
        profile,
        scroller,
        currentBranch,
        loadMore,
        branchOptions,
        visibleCommits,
        displayedCommit,
        toggleCommit,
        selectCommit,
        measureExpanded,
        onScroll,
        notRepository,
        shownBranch,
        offsetOf,
        first,
        last,
        totalHeight,
    } = useGitHistoryModel({ root, filePath, onClearFile, fullWorkspace });

    if (root === undefined) return null;

    return (
        <div
            className={
                fullWorkspace
                    ? 'flex h-full min-h-0 min-w-0 flex-1 text-xs max-[900px]:flex-col'
                    : 'flex h-full min-h-0 flex-col text-xs'
            }
        >
            <div
                className={
                    fullWorkspace
                        ? 'flex h-full min-h-0 min-w-0 w-[34%] max-w-[480px] shrink-0 flex-col border-r border-border max-[900px]:h-[42%] max-[900px]:w-full max-[900px]:max-w-none max-[900px]:border-r-0 max-[900px]:border-b'
                        : 'flex h-full min-h-0 flex-col'
                }
            >
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-sidebar/40 px-2 py-1">
                    {filePath === null && branchOptions.length > 0 && (
                        <>
                            <InputSelect
                                options={branchOptions}
                                value={shownBranch}
                                placeholder={t('history.branch')}
                                className={
                                    fullWorkspace
                                        ? 'h-7 min-h-0 w-[260px] px-2 py-0 text-xs'
                                        : 'h-7 w-44'
                                }
                                onChange={(value) =>
                                    setBranch(
                                        value === currentBranch ? null : value,
                                    )
                                }
                            />
                            {compare !== null && (
                                <span
                                    title={t('history.ahead_behind', {
                                        ahead: compare.ahead,
                                        behind: compare.behind,
                                    })}
                                    className="text-muted-foreground tabular-nums"
                                >
                                    ↑{compare.ahead} ↓{compare.behind}
                                </span>
                            )}
                        </>
                    )}
                    {filePath !== null && (
                        <span className="flex max-w-full min-w-0 items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2">
                            <span className="truncate">
                                {t('history.file_chip', { path: filePath })}
                            </span>
                            <button
                                type="button"
                                aria-label={t('history.clear_file')}
                                title={t('history.clear_file')}
                                onClick={onClearFile}
                                className="rounded-full p-0.5 transition-colors duration-150 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
                            >
                                <X aria-hidden="true" className="size-3" />
                            </button>
                        </span>
                    )}
                    {!fullWorkspace && (
                        <Field
                            name="history-filter"
                            className="ml-auto w-56 min-w-0"
                            value={filterInput}
                            placeholder={t('history.filter')}
                            aria-label={t('history.filter')}
                            autoComplete="off"
                            onChange={(event) =>
                                setFilterInput(event.target.value)
                            }
                        />
                    )}
                </div>
                <div
                    ref={scroller}
                    onScroll={onScroll}
                    className="min-h-0 flex-1 overflow-y-auto"
                >
                    {loading && (
                        <p className="px-3 py-2 text-muted-foreground">
                            {t('history.loading')}
                        </p>
                    )}
                    {!loading && notRepository && (
                        <p className="px-3 py-2 text-muted-foreground">
                            {t('history.not_repository')}
                        </p>
                    )}
                    {!loading && error !== null && !notRepository && (
                        <p role="alert" className="px-3 py-2 text-destructive">
                            {t('history.error', { message: error })}
                        </p>
                    )}
                    {!loading && error === null && commits.length === 0 && (
                        <p className="px-3 py-2 text-muted-foreground">
                            {t('history.empty')}
                        </p>
                    )}
                    {!loading &&
                        commits.length > 0 &&
                        visibleCommits.length === 0 && (
                            <p className="px-3 py-2 text-muted-foreground">
                                {t('history.no_match')}
                            </p>
                        )}
                    <ul
                        className={
                            fullWorkspace
                                ? 'w-full min-w-0'
                                : 'max-w-5xl min-w-0'
                        }
                        style={{
                            paddingTop: offsetOf(first),
                            paddingBottom: Math.max(
                                0,
                                totalHeight - offsetOf(last),
                            ),
                        }}
                    >
                        {visibleCommits.slice(first, last).map((commit) => {
                            const isOpen = fullWorkspace
                                ? displayedCommit?.hash === commit.hash
                                : expanded === commit.hash;

                            return (
                                <li key={commit.hash}>
                                    <CommitRow
                                        commit={commit}
                                        ownAvatar={
                                            profile !== null &&
                                            isProfileAuthor(commit, profile)
                                                ? profile.avatar
                                                : ''
                                        }
                                        isOpen={isOpen}
                                        selectionMode={fullWorkspace}
                                        onToggle={
                                            fullWorkspace
                                                ? selectCommit
                                                : toggleCommit
                                        }
                                    />
                                    {isOpen && !fullWorkspace && (
                                        <div ref={measureExpanded}>
                                            <CommitFiles
                                                root={root}
                                                hash={commit.hash}
                                            />
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {hasMore && (
                        <div className="p-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={loadingMore}
                                onClick={loadMore}
                            >
                                {loadingMore
                                    ? t('history.loading')
                                    : t('history.load_more')}
                            </Button>
                        </div>
                    )}
                </div>
            </div>
            {fullWorkspace && (
                <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {displayedCommit === null ? (
                        <div className="flex flex-1 items-center justify-center px-6 text-center text-xs text-muted-foreground">
                            {loading
                                ? t('history.loading')
                                : error !== null
                                  ? t('history.error', { message: error })
                                  : t('history.empty')}
                        </div>
                    ) : (
                        <div
                            key={`${root}:${displayedCommit.hash}`}
                            className="flex min-h-0 min-w-0 flex-1 animate-in flex-col duration-150 ease-out fade-in motion-reduce:animate-none"
                        >
                            <header className="shrink-0 border-b border-border px-3 py-2">
                                <h2 className="truncate text-sm font-semibold">
                                    {displayedCommit.subject}
                                </h2>
                                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                    <span>{displayedCommit.authorName}</span>
                                    <time
                                        dateTime={new Date(
                                            displayedCommit.timestamp * 1000,
                                        ).toISOString()}
                                    >
                                        {new Date(
                                            displayedCommit.timestamp * 1000,
                                        ).toLocaleString()}
                                    </time>
                                    {shownBranch !== null && (
                                        <span
                                            className="inline-flex min-w-0 items-center gap-1"
                                            aria-label={`${t('history.branch')}: ${shownBranch}`}
                                            title={`${t('history.branch')}: ${shownBranch}`}
                                        >
                                            <GitBranch
                                                aria-hidden="true"
                                                className="size-3 shrink-0"
                                            />
                                            <span className="max-w-48 truncate">
                                                {shownBranch}
                                            </span>
                                        </span>
                                    )}
                                    <code
                                        className="rounded bg-muted px-1 py-0.5 font-mono"
                                        title={displayedCommit.hash}
                                        aria-label={`${displayedCommit.shortHash} (${displayedCommit.hash})`}
                                    >
                                        {displayedCommit.shortHash}
                                    </code>
                                </div>
                            </header>
                            <CommitFiles
                                root={root}
                                hash={displayedCommit.hash}
                                indentClassName=""
                                layout="split"
                                className="min-h-0"
                            />
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}
