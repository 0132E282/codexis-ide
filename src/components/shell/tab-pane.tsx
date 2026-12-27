import { useMemo } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import { usePanelPlacement } from '@/hooks/use-panel-placement';

const ignore = () => undefined;
const NO_CHANGES: never[] = [];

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
