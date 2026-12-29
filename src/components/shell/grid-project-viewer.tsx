import { useCallback, useEffect, useRef } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import { LocalBranchPopover } from '@/components/ai-chat/branch-popover';
import { askAssistant } from '@/components/shell/workspace-pane';
import type { AgentSelection } from '@/lib/ide';
import { OPEN_PROJECT_WINDOW_EVENT } from '@/lib/project-window';
import {
    removeViewerFile,
    reportViewerFiles,
    takeRestoreFiles,
    viewerFilesOf,
} from '@/lib/workbench-tabs';

const ignore = () => undefined;
const NO_CHANGES: never[] = [];

type ViewerProps = React.ComponentProps<typeof CodeViewer>;

export function GridProjectViewer({
    root,
    pollLocalChanges,
    openRequest,
    closeRequest,
    treePlacement,
    treeClosed,
    aiSelection,
    onClosePanel,
    onTreeClosedChange,
    onVisibleChange,
    onAttachFile,
}: {
    root: string;
    pollLocalChanges: boolean;
    openRequest: ViewerProps['openRequest'];
    closeRequest: ViewerProps['closeRequest'];
    treePlacement: ViewerProps['treePlacement'];
    treeClosed: boolean;
    aiSelection: AgentSelection | undefined;
    onClosePanel: () => void;
    onTreeClosedChange: ViewerProps['onTreeClosedChange'];
    onVisibleChange: (root: string, isVisible: boolean) => void;
    onAttachFile: (root: string, path: string) => void;
}) {
    const hasRestored = useRef(false);
    const reportViewerTabs = useCallback(
        (tabs: string[], preview: string | null) => {
            if (tabs.length === 0 && !hasRestored.current) {
                return;
            }

            reportViewerFiles(root, tabs, preview);
        },
        [root],
    );
    const restoreViewerTabs = useCallback(() => {
        hasRestored.current = true;

        const saved = takeRestoreFiles(root);

        return saved.length > 0 ? saved : viewerFilesOf(root);
    }, [root]);
    const onEditorVisible = useCallback(
        (isVisible: boolean) => onVisibleChange(root, isVisible),
        [onVisibleChange, root],
    );

    useEffect(
        () => () => onVisibleChange(root, false),
        [onVisibleChange, root],
    );

    return (
        <CodeViewer
            pollLocalChanges={pollLocalChanges}
            onFilesReport={reportViewerTabs}
            restoreTabs={restoreViewerTabs}
            openRequest={openRequest}
            closeRequest={closeRequest}
            onFileClosed={(path) => removeViewerFile(root, path)}
            treePlacement={treePlacement}
            treeClosed={treeClosed}
            onClosePanel={onClosePanel}
            onOpenSeparateWindow={() =>
                window.dispatchEvent(new Event(OPEN_PROJECT_WINDOW_EVENT))
            }
            fillsColumn
            hasWindowButtons={false}
            treeToolbarInfo={<LocalBranchPopover root={root} iconOnly />}
            onEditorVisible={onEditorVisible}
            onTreeClosedChange={onTreeClosedChange}
            onAttachFile={(path) => onAttachFile(root, path)}
            repo={`local:${root}`}
            repos={[`local:${root}`]}
            onViewRepo={ignore}
            changes={NO_CHANGES}
            assistant={{ name: 'Codexis' }}
            aiSelection={aiSelection}
            onInlineAsk={askAssistant(root)}
        />
    );
}
