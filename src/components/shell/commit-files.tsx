import { useEffect, useMemo, useState } from 'react';
import { DiffView } from '@/components/ai-chat/diff-view';
import {
    diffCache,
    describeError,
    filesCache,
    rememberDiff,
    type Request,
} from '@/components/shell/commit-files-cache';
import { parseDiff } from '@/lib/diff-parser';
import { t } from '@/lib/i18n';
import { ide } from '@/lib/ide';
import type { GitCommitFile, GitFileDiff } from '@/lib/ide';

function FileDiffView({
    root,
    hash,
    path,
    fillHeight = false,
}: {
    root: string;
    hash: string;
    path: string;
    fillHeight?: boolean;
}) {
    const cacheKey = `${root}\n${hash}\n${path}`;
    const [request, setRequest] = useState<Request<GitFileDiff>>(() => {
        const cached = diffCache.get(cacheKey);

        return cached === undefined
            ? { state: 'loading' }
            : { state: 'done', value: cached };
    });

    useEffect(() => {
        if (diffCache.has(cacheKey)) {
            return;
        }

        let current = true;

        ide.gitCommitFileDiff(hash, path, root).then(
            (value) => {
                rememberDiff(cacheKey, value);

                if (current) {
                    setRequest({ state: 'done', value });
                }
            },
            (error: unknown) =>
                current &&
                setRequest({ state: 'failed', message: describeError(error) }),
        );

        return () => {
            current = false;
        };
    }, [cacheKey, root, hash, path]);

    const rows = useMemo(
        () => (request.state === 'done' ? parseDiff(request.value.diff) : null),
        [request],
    );

    if (request.state === 'loading') {
        return (
            <p className="px-3 py-2 text-xs text-muted-foreground">
                {t('changes_panel.commit_diff_loading')}
            </p>
        );
    }

    if (request.state === 'failed') {
        return (
            <p role="alert" className="px-3 py-2 text-xs text-destructive">
                {t('changes_panel.commit_error', { message: request.message })}
            </p>
        );
    }

    return (
        <div
            className={`${fillHeight ? 'h-full min-h-0' : 'max-h-80'} animate-in overflow-auto border-t bg-background duration-150 ease-out fade-in motion-reduce:animate-none`}
        >
            {request.value.diff.trim() === '' ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                    {t('changes_panel.commit_diff_empty')}
                </p>
            ) : rows !== null ? (
                <DiffView rows={rows} />
            ) : (
                <pre className="px-3 py-1 font-mono text-xs whitespace-pre">
                    {request.value.diff}
                </pre>
            )}
            {request.value.truncated && (
                <p className="px-3 py-1 text-xs text-muted-foreground">
                    {t('changes_panel.commit_diff_truncated')}
                </p>
            )}
        </div>
    );
}

export function CommitFiles({
    root,
    hash,
    indentClassName = 'pl-9',
    className = '',
    layout = 'inline',
}: {
    root: string;
    hash: string;
    indentClassName?: string;
    className?: string;
    layout?: 'inline' | 'split';
}) {
    const cacheKey = `${root}\n${hash}`;
    const [request, setRequest] = useState<Request<GitCommitFile[]>>(() => {
        const cached = filesCache.get(cacheKey);

        return cached === undefined
            ? { state: 'loading' }
            : { state: 'done', value: cached };
    });
    const [openPath, setOpenPath] = useState<string | null>(null);

    useEffect(() => {
        if (filesCache.has(cacheKey)) {
            return;
        }

        let current = true;

        ide.gitCommitFiles(hash, root).then(
            (value) => {
                filesCache.set(cacheKey, value);

                if (current) {
                    setRequest({ state: 'done', value });
                }
            },
            (error: unknown) =>
                current &&
                setRequest({ state: 'failed', message: describeError(error) }),
        );

        return () => {
            current = false;
        };
    }, [cacheKey, root, hash]);

    if (request.state === 'loading') {
        return (
            <p
                className={`py-1 ${indentClassName} text-xs text-muted-foreground`}
            >
                {t('changes_panel.commit_files_loading')}
            </p>
        );
    }

    if (request.state === 'failed') {
        return (
            <p
                role="alert"
                className={`py-1 ${indentClassName} text-xs text-destructive`}
            >
                {t('changes_panel.commit_error', { message: request.message })}
            </p>
        );
    }

    if (request.value.length === 0) {
        return (
            <p
                className={`py-1 ${indentClassName} text-xs text-muted-foreground`}
            >
                {t('changes_panel.commit_no_files')}
            </p>
        );
    }

    if (layout === 'split') {
        return (
            <div
                className={`flex min-h-0 min-w-0 flex-1 max-[900px]:flex-col ${className}`}
            >
                <ul
                    aria-label={t('changes_panel.commit_files_label')}
                    className="w-[min(36%,360px)] min-w-48 shrink-0 overflow-y-auto border-r border-border max-[900px]:max-h-48 max-[900px]:w-full max-[900px]:min-w-0 max-[900px]:border-r-0 max-[900px]:border-b"
                >
                    {request.value.map((file) => (
                        <li key={file.path}>
                            <button
                                type="button"
                                aria-pressed={openPath === file.path}
                                onClick={() => setOpenPath(file.path)}
                                className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs transition-colors duration-150 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none ${openPath === file.path ? 'bg-accent/60' : ''}`}
                            >
                                <span
                                    className="min-w-0 flex-1 truncate"
                                    title={file.path}
                                >
                                    {file.path}
                                </span>
                                {file.additions !== null && (
                                    <span className="shrink-0 text-green-600 tabular-nums">
                                        +{file.additions}
                                    </span>
                                )}
                                {file.deletions !== null && (
                                    <span className="shrink-0 text-red-600 tabular-nums">
                                        −{file.deletions}
                                    </span>
                                )}
                            </button>
                        </li>
                    ))}
                </ul>
                <div className="h-full min-h-0 min-w-0 flex-1 overflow-auto">
                    {openPath === null ? (
                        <p className="px-3 py-2 text-xs text-muted-foreground">
                            {t('changes_panel.commit_select_file')}
                        </p>
                    ) : (
                        <FileDiffView
                            key={openPath}
                            root={root}
                            hash={hash}
                            path={openPath}
                            fillHeight
                        />
                    )}
                </div>
            </div>
        );
    }

    return (
        <ul
            aria-label={t('changes_panel.commit_files_label')}
            className={`animate-in pb-1 duration-150 ease-out fade-in motion-reduce:animate-none ${indentClassName} ${className}`.trimEnd()}
        >
            {request.value.map((file) => (
                <li key={file.path}>
                    <button
                        type="button"
                        aria-expanded={openPath === file.path}
                        onClick={() =>
                            setOpenPath(
                                openPath === file.path ? null : file.path,
                            )
                        }
                        className="flex w-full items-center gap-2 px-2 py-0.5 text-left text-xs transition-colors duration-150 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
                    >
                        <span className="w-4 shrink-0 font-mono font-medium text-muted-foreground">
                            {file.status}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                            {file.path}
                        </span>
                        {file.additions !== null && (
                            <span className="shrink-0 text-green-600 tabular-nums">
                                +{file.additions}
                            </span>
                        )}
                        {file.deletions !== null && (
                            <span className="shrink-0 text-red-600 tabular-nums">
                                −{file.deletions}
                            </span>
                        )}
                    </button>
                    {openPath === file.path && (
                        <FileDiffView
                            root={root}
                            hash={hash}
                            path={file.path}
                        />
                    )}
                </li>
            ))}
        </ul>
    );
}
