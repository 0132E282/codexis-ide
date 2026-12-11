import type {
    ComponentProps,
    CSSProperties,
    PointerEvent as ReactPointerEvent,
    ReactNode,
} from 'react';
import {
    AlignLeft,
    Check,
    ChevronDown,
    CircleAlert,
    Columns2,
    FileCode2,
    LoaderCircle,
    Search,
} from 'lucide-react';
import { FileIcon } from '@/components/ai-chat/file-icon';
import {
    DiffLineCommentButton,
    EmptyLineNumber,
    PullRequestInlineComments,
} from '@/components/shell/pull-request-discussion';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type {
    RailGithubInlineCommentSide,
    RailGithubPullRequestDiscussionItem,
    RailGithubPullRequestFiles,
} from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import type { DiffRow } from '@/components/shell/pull-request-diff';

function fileName(path: string): string {
    return path.split('/').at(-1) ?? path;
}

type ChangedFile = RailGithubPullRequestFiles['files'][number];
type VisibleFileGroup = { directory: string; files: ChangedFile[] };
type DiffLineCommentProps = ComponentProps<typeof DiffLineCommentButton>;

const FADE_IN =
    'animate-in duration-150 ease-out fade-in motion-reduce:animate-none';
const SPINNER_CLASS = 'animate-spin motion-reduce:animate-none';

const DIFF_MODES = [
    { mode: 'unified', icon: AlignLeft },
    { mode: 'split', icon: Columns2 },
] as const;

type GetDiffLineCommentProps = (
    path: string,
    line: number,
    side: RailGithubInlineCommentSide,
) => DiffLineCommentProps;
function DiffRowView({
    row,
    diffMode,
    path,
    getDiffLineCommentProps,
    comments,
}: {
    row: DiffRow;
    diffMode: 'split' | 'unified';
    path: string;
    getDiffLineCommentProps: GetDiffLineCommentProps;
    comments: RailGithubPullRequestDiscussionItem[];
}) {
    const split = diffMode === 'split';
    if (row.kind === 'hunk') {
        return (
            <>
                <div className="border-b border-border bg-sky-500/10 px-3 py-1 text-sky-300">
                    {row.oldText}
                </div>
                {split && <PullRequestInlineComments items={comments} />}
            </>
        );
    }
    const changed = row.kind === 'change';

    function renderCell(
        side: RailGithubInlineCommentSide,
        line: number | null,
        text: string,
    ) {
        const left = side === 'LEFT';
        if (!split && changed && line === null) return null;
        const marker = left ? '−' : '+';
        const color = left ? 'text-rose-400' : 'text-emerald-400';
        const highlight = left ? 'bg-rose-500/15' : 'bg-emerald-500/15';
        const hasButton = line !== null && (split || changed || line !== 0);
        return (
            <div
                className={cn(
                    'grid',
                    split
                        ? 'min-w-0 grid-cols-[2.5rem_minmax(0,1fr)]'
                        : 'grid-cols-[1.5rem_3rem_minmax(0,1fr)]',
                    split && !left && 'border-l border-border',
                    changed && line !== null && highlight,
                )}
            >
                {!split && (
                    <span
                        className={cn(
                            'select-none text-center',
                            changed ? color : 'text-muted-foreground',
                        )}
                    >
                        {changed ? marker : ' '}
                    </span>
                )}
                {hasButton ? (
                    <DiffLineCommentButton
                        {...getDiffLineCommentProps(path, line, side)}
                    />
                ) : (
                    <EmptyLineNumber />
                )}
                <pre className="overflow-hidden whitespace-pre px-2">
                    {text}
                </pre>
            </div>
        );
    }
    return (
        <div>
            <div className={split ? 'grid grid-cols-2' : undefined}>
                {(split || changed) &&
                    renderCell('LEFT', row.oldLine, row.oldText)}
                {renderCell('RIGHT', row.newLine, row.newText)}
            </div>
            <PullRequestInlineComments items={comments} />
        </div>
    );
}

export function PullRequestChangesPane({
    pullRequestActionBar,
    isSelectedMerged,
    changedFiles,
    additions,
    deletions,
    diffMode,
    setDiffMode,
    changedFilesWidth,
    changedFilesResizeHandleProps,
    fileSearch,
    onFileSearchChange,
    filesLoading,
    filesErrorMessage,
    visibleFileGroups,
    selectedFile,
    onSelectFilePath,
    onPointerUp,
    onPointerCancel,
    commentsWithoutDiffLine,
    diffRows,
    getDiffLineCommentProps,
    commentsForDiffRow,
}: {
    pullRequestActionBar: ReactNode;
    isSelectedMerged: boolean;
    changedFiles: ChangedFile[];
    additions: number;
    deletions: number;
    diffMode: 'split' | 'unified';
    setDiffMode: (mode: 'split' | 'unified') => void;
    changedFilesWidth: number;
    changedFilesResizeHandleProps: ComponentProps<'div'>;
    fileSearch: string;
    onFileSearchChange: (search: string) => void;
    filesLoading: boolean;
    filesErrorMessage: string | null;
    visibleFileGroups: VisibleFileGroup[];
    selectedFile: ChangedFile | null;
    onSelectFilePath: (path: string) => void;
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
    commentsWithoutDiffLine: RailGithubPullRequestDiscussionItem[];
    diffRows: DiffRow[];
    getDiffLineCommentProps: GetDiffLineCommentProps;
    commentsForDiffRow: (row: DiffRow) => RailGithubPullRequestDiscussionItem[];
}) {
    return (
        <div
            id="github-pr-panel"
            role="tabpanel"
            aria-labelledby="github-pr-tab-changes"
            className={`flex min-h-0 flex-1 flex-col overflow-hidden ${FADE_IN}`}
        >
            {!isSelectedMerged && (
                <div className="shrink-0 px-4 pt-3 sm:px-5">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        {pullRequestActionBar}
                    </div>
                </div>
            )}
            <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-2.5 text-xs sm:px-5">
                <span className="flex items-center gap-2 font-medium">
                    <FileCode2
                        aria-hidden="true"
                        className="size-4 text-muted-foreground"
                    />
                    {t('github_pr.files_changed', {
                        count: changedFiles.length,
                    })}
                </span>
                <span className="font-mono text-emerald-400">+{additions}</span>
                <span className="font-mono text-rose-400">−{deletions}</span>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                    {isSelectedMerged && pullRequestActionBar}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" variant="outline" size="xs">
                                {t('github_pr.diff_layout')}
                                <ChevronDown aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {DIFF_MODES.map(({ mode, icon: Icon }) => (
                                <DropdownMenuItem
                                    key={mode}
                                    onSelect={() => setDiffMode(mode)}
                                >
                                    <Icon aria-hidden="true" />
                                    {t(`github_pr.diff_view_${mode}`)}
                                    {diffMode === mode && (
                                        <Check
                                            aria-hidden="true"
                                            className="ml-auto"
                                        />
                                    )}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
            <div
                style={
                    {
                        '--changed-files-width': `${changedFilesWidth}px`,
                    } as CSSProperties
                }
                className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] grid-cols-[minmax(10rem,var(--changed-files-width))_minmax(0,1fr)] max-[760px]:grid-rows-[auto_minmax(24rem,1fr)] max-[760px]:grid-cols-1"
            >
                <aside className="relative flex min-h-0 flex-col max-[760px]:border-b">
                    <ResizeHandle
                        label={t('github_pr.resize_changed_files')}
                        className="right-0 left-auto w-4 translate-x-1/2 max-[760px]:hidden"
                        {...changedFilesResizeHandleProps}
                    />
                    <div className="relative border-b border-border p-2">
                        <Search
                            aria-hidden="true"
                            className="absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            value={fileSearch}
                            onChange={(event) =>
                                onFileSearchChange(event.target.value)
                            }
                            placeholder={t('github_pr.filter_files')}
                            aria-label={t('github_pr.filter_files')}
                            className="h-8 pl-8 text-xs"
                        />
                    </div>
                    {filesLoading ? (
                        <p
                            role="status"
                            className="flex items-center gap-2 px-3 py-5 text-xs text-muted-foreground"
                        >
                            <LoaderCircle
                                aria-hidden="true"
                                className={`size-4 ${SPINNER_CLASS}`}
                            />
                            {t('github_pr.files_loading')}
                        </p>
                    ) : filesErrorMessage !== null ? (
                        <p
                            role="status"
                            className="flex items-center gap-2 px-3 py-5 text-xs text-muted-foreground"
                        >
                            <CircleAlert
                                aria-hidden="true"
                                className="size-4 shrink-0"
                            />
                            {filesErrorMessage}
                        </p>
                    ) : changedFiles.length === 0 ? (
                        <p className="px-3 py-5 text-xs text-muted-foreground">
                            {t('github_pr.files_empty')}
                        </p>
                    ) : (
                        <div
                            className={`min-h-0 flex-1 overflow-y-auto p-2 ${FADE_IN}`}
                        >
                            {visibleFileGroups.map(({ directory, files }) => (
                                <section key={directory} className="mb-2">
                                    <h3 className="flex items-center gap-1.5 truncate px-1 py-1 text-base font-medium text-muted-foreground">
                                        <ChevronDown
                                            aria-hidden="true"
                                            className="size-5 shrink-0"
                                        />
                                        <FileIcon
                                            name={fileName(directory)}
                                            dir
                                            open
                                            className="size-5"
                                        />
                                        <span className="truncate">
                                            {directory}
                                        </span>
                                    </h3>
                                    <ul>
                                        {files.map((file) => {
                                            const isSelected =
                                                selectedFile?.path ===
                                                file.path;
                                            const name = fileName(file.path);

                                            return (
                                                <li key={file.path}>
                                                    <button
                                                        type="button"
                                                        aria-pressed={
                                                            isSelected
                                                        }
                                                        onClick={() =>
                                                            onSelectFilePath(
                                                                file.path,
                                                            )
                                                        }
                                                        title={file.path}
                                                        className={`flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-base transition-colors duration-150 hover:bg-accent/60 motion-reduce:transition-none ${isSelected ? 'bg-accent/70' : ''}`}
                                                    >
                                                        <FileIcon
                                                            name={name}
                                                            className="size-5 shrink-0 text-muted-foreground"
                                                        />
                                                        <span className="min-w-0 flex-1 truncate font-mono">
                                                            {name}
                                                        </span>
                                                        <span className="shrink-0 font-mono text-emerald-400">
                                                            +{file.additions}
                                                        </span>
                                                        <span className="shrink-0 font-mono text-rose-400">
                                                            −{file.deletions}
                                                        </span>
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </section>
                            ))}
                        </div>
                    )}
                </aside>
                <section
                    aria-label={t('github_pr.diff_preview')}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerCancel}
                    className="min-h-0 min-w-0 overflow-auto rounded-md border border-border"
                >
                    {selectedFile ? (
                        <>
                            <header className="sticky top-0 z-10 flex min-w-[42rem] items-center justify-between gap-3 border-b border-border bg-background px-3 py-2.5">
                                <span className="flex min-w-0 items-center gap-2">
                                    <FileCode2
                                        aria-hidden="true"
                                        className="size-4 shrink-0 text-muted-foreground"
                                    />
                                    <span
                                        className="truncate font-mono text-sm font-medium"
                                        title={selectedFile.path}
                                    >
                                        {selectedFile.path}
                                    </span>
                                </span>
                                <span className="shrink-0 font-mono text-sm">
                                    <span className="text-emerald-400">
                                        +{selectedFile.additions}
                                    </span>{' '}
                                    <span className="text-rose-400">
                                        −{selectedFile.deletions}
                                    </span>
                                </span>
                            </header>
                            {commentsWithoutDiffLine.length > 0 && (
                                <PullRequestInlineComments
                                    items={commentsWithoutDiffLine}
                                />
                            )}
                            {selectedFile.patch === null ? (
                                <p className="px-4 py-6 text-sm text-muted-foreground">
                                    {t('github_pr.diff_unavailable')}
                                </p>
                            ) : diffRows.length === 0 ? (
                                <p className="px-4 py-6 text-sm text-muted-foreground">
                                    {t('github_pr.diff_empty')}
                                </p>
                            ) : (
                                <div
                                    key={`${diffMode}:${selectedFile.path}`}
                                    className={`min-w-[42rem] font-mono text-sm leading-5 ${FADE_IN}`}
                                >
                                    {diffMode === 'split' ? (
                                        <div className="sticky top-9 z-[1] grid grid-cols-2 border-b border-border bg-card/80 text-[11px] text-muted-foreground">
                                            <div className="px-3 py-1.5">
                                                − {t('github_pr.removed_lines')}
                                            </div>
                                            <div className="border-l border-border px-3 py-1.5">
                                                + {t('github_pr.added_lines')}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="sticky top-9 z-[1] border-b border-border bg-card/80 px-3 py-1.5 text-[11px] text-muted-foreground">
                                            {t('github_pr.diff_view_unified')}
                                        </div>
                                    )}
                                    {diffRows.map((row) => (
                                        <DiffRowView
                                            key={row.id}
                                            row={row}
                                            diffMode={diffMode}
                                            path={selectedFile.path}
                                            getDiffLineCommentProps={
                                                getDiffLineCommentProps
                                            }
                                            comments={commentsForDiffRow(row)}
                                        />
                                    ))}
                                </div>
                            )}
                        </>
                    ) : (
                        <p className="px-4 py-6 text-sm text-muted-foreground">
                            {t('github_pr.select_file')}
                        </p>
                    )}
                </section>
            </div>
        </div>
    );
}
