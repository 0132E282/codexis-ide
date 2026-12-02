import { ChevronRight } from 'lucide-react';
import { Fragment, useMemo } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import { FileIcon } from '@/components/ai-chat/file-icon';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { t } from '@/lib/i18n';

const ignore = () => undefined;
const NO_CHANGES: never[] = [];

/** A file tab dropped on the split screen: the code viewer with that one file open (the tree stays closed, the pane is narrow). */
export function FilePane({ root, path }: { root: string; path: string }) {
    const treePlacement = usePanelPlacement('file-tree', 'left');
    const repo = `local:${root}`;
    const openRequest = useMemo(() => ({ repo, path, id: 1 }), [repo, path]);

    return (
        <div
            data-testid="file-tab-view"
            data-path={path}
            className="flex min-h-0 min-w-0 flex-1"
        >
            <CodeViewer
                repo={repo}
                repos={[repo]}
                onViewRepo={ignore}
                changes={NO_CHANGES}
                openRequest={openRequest}
                treePlacement={treePlacement}
                treeClosed
                fillsColumn
                alwaysShowEditor
                hasWindowButtons={false}
            />
        </div>
    );
}

/** The path of the open file under the strip, VS Code style: a folder segment shows that folder in the tree. */
export function FileBreadcrumb({
    path,
    onRevealFolder,
}: {
    path: string;
    onRevealFolder: (folder: string) => void;
}) {
    const segments = path.split('/').filter(Boolean);

    return (
        <nav
            data-testid="file-breadcrumb"
            aria-label={t('titlebar_tabs.breadcrumb')}
            className="flex h-6 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border bg-background px-3 text-xs text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
            {segments.map((segment, index) => {
                const isFile = index === segments.length - 1;
                const folder = segments.slice(0, index + 1).join('/');

                return (
                    <Fragment key={folder}>
                        {index > 0 && (
                            <ChevronRight
                                aria-hidden="true"
                                className="size-3 shrink-0 opacity-60"
                            />
                        )}
                        {isFile ? (
                            <span
                                aria-current="page"
                                className="flex shrink-0 items-center gap-1 text-foreground"
                            >
                                <FileIcon name={segment} className="size-3.5" />
                                {segment}
                            </span>
                        ) : (
                            <button
                                type="button"
                                title={t('titlebar_tabs.reveal_folder', {
                                    path: folder,
                                })}
                                onClick={() => onRevealFolder(folder)}
                                className="shrink-0 rounded-sm px-0.5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                {segment}
                            </button>
                        )}
                    </Fragment>
                );
            })}
        </nav>
    );
}
