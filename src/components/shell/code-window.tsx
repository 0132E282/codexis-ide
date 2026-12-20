import { FolderGit2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import { Button } from '@/components/ui/button';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { ide } from '@/lib/ide';
import { t } from '@/lib/i18n';

const noop = () => undefined;

function CodeWindowBody({ root }: { root: string }) {
    const repo = `local:${root}`;
    const treePlacement = usePanelPlacement('code-window-tree-left', 'left');
    const [treeClosed, setTreeClosed] = useState(false);

    return (
        <div className="flex h-full flex-col">
            <div className="flex min-h-0 min-w-0 flex-1 [&>aside]:grow-0 [&>section]:w-auto! [&>section]:flex-1">
                <CodeViewer
                    alwaysShowEditor
                    hasWindowButtons={false}
                    chatCollapsed
                    fillsColumn
                    detachedWindow
                    treeClosed={treeClosed}
                    onTreeClosedChange={setTreeClosed}
                    treePlacement={treePlacement}
                    repo={repo}
                    repos={[repo]}
                    onViewRepo={noop}
                    changes={[]}
                    assistant={{ name: 'Codexis' }}
                />
            </div>
        </div>
    );
}

export function CodeWindow() {
    const [roots, setRoots] = useState<string[] | null | undefined>(undefined);
    const [current, setCurrent] = useState(0);
    const projectTabs = useRef<HTMLDivElement>(null);

    useEffect(() => {
        void ide
            .terminalWindowRoot()
            .then((folders) =>
                setRoots(folders === null ? null : folders.split('\n')),
            )
            .catch(() => setRoots(null));
    }, []);

    if (roots === undefined || roots === null) {
        return null;
    }

    return (
        <div className="flex h-screen min-h-0 flex-col bg-background text-foreground">
            <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-sidebar/60 px-3">
                <FolderGit2
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                />
                <div
                    ref={projectTabs}
                    role="tablist"
                    aria-label={t('common.projects')}
                    className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto"
                    onKeyDown={(event) => {
                        if (
                            ![
                                'ArrowLeft',
                                'ArrowRight',
                                'Home',
                                'End',
                            ].includes(event.key)
                        )
                            return;
                        event.preventDefault();
                        const next =
                            event.key === 'Home'
                                ? 0
                                : event.key === 'End'
                                  ? roots.length - 1
                                  : (current +
                                        (event.key === 'ArrowRight' ? 1 : -1) +
                                        roots.length) %
                                    roots.length;
                        setCurrent(next);
                        projectTabs.current
                            ?.querySelectorAll<HTMLElement>('[role="tab"]')
                            [next]?.focus();
                    }}
                >
                    {roots.map((root, index) => (
                        <Button
                            key={root}
                            type="button"
                            role="tab"
                            variant="ghost"
                            size="sm"
                            aria-selected={index === current}
                            tabIndex={index === current ? 0 : -1}
                            title={root}
                            onClick={() => setCurrent(index)}
                            className={
                                index === current
                                    ? 'h-8 max-w-52 shrink-0 bg-accent text-foreground'
                                    : 'h-8 max-w-52 shrink-0 text-muted-foreground'
                            }
                        >
                            <span className="truncate">
                                {root.split('/').pop() || root}
                            </span>
                        </Button>
                    ))}
                </div>
            </div>
            <div className="min-h-0 flex-1">
                {roots.map((root, index) => (
                    <div
                        key={root}
                        className={index === current ? 'h-full' : 'hidden'}
                    >
                        <CodeWindowBody root={root} />
                    </div>
                ))}
            </div>
        </div>
    );
}
