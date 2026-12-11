import { t } from '@/lib/i18n';

import { useEffect, useRef, useState } from 'react';

import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';

import { useFullscreen } from '@/hooks/use-fullscreen';

import { useFileSession } from '@/components/code-viewer/hooks/use-file-session';

import { useCursorStore } from '@/components/code-viewer/components/cursor-position';

import { useEditorOptions } from '@/components/code-viewer/hooks/use-editor-options';

import { useFileTree } from '@/components/code-viewer/hooks/use-file-tree';

import { usePanelWidths } from '@/components/code-viewer/hooks/use-panel-widths';

import { type useCodeViewerModel } from './use-code-viewer-model';

export function useCodeViewerSession({
    repo,
    branch = null,
    changes,
    openRequest = null,
    onActiveFile,
    chatCollapsed = false,
    treePlacement,
    treeClosed,
    widthBudget,
    onMarkedFiles,
    hasWindowButtons = true,
    onFilesReport,
    onGitChanges,
    closeRequest = null,
    pinRequest = null,
    revealRequest = null,
    restoreTabs,
}: Parameters<typeof useCodeViewerModel>[0]) {
    // * No room is kept for the window buttons in fullscreen, nor where they are not over the window.
    const isFullscreen = useFullscreen() || !hasWindowButtons;
    const { copy: copyPath } = useCopyToClipboard();
    const layoutRef = useRef<HTMLDivElement>(null);
    const [availableWidth, setAvailableWidth] = useState(
        () => window.innerWidth,
    );
    const [hasMeasuredWidth, setHasMeasuredWidth] = useState(false);
    const sizingWidth = widthBudget ?? availableWidth;
    const { fileWidth, changesWidth, treeWidth } = usePanelWidths(
        chatCollapsed,
        sizingWidth,
        hasMeasuredWidth,
        treePlacement.placement === 'left' ? 'trailing' : 'leading',
        treeClosed !== true,
    );

    useEffect(() => {
        const element = layoutRef.current;

        if (element === null) {
            return;
        }

        const observer = new ResizeObserver(([entry]) => {
            const nextWidth = Math.floor(entry.contentRect.width);

            setAvailableWidth((currentWidth) =>
                currentWidth === nextWidth ? currentWidth : nextWidth,
            );
            setHasMeasuredWidth(true);
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, []);
    const localRoot = repo.startsWith('local:') ? repo.slice(6) : null;
    // * The local repo is addressed by its full path; only the folder name is shown.
    const sourceName = localRoot
        ? t('common.local_machine_name', {
              name: localRoot.split('/').pop() || localRoot,
          })
        : repo;
    const cursorStore = useCursorStore();
    const { options: editorOptions, setOption: setEditorOption } =
        useEditorOptions();
    const {
        paths,
        error,
        filter,
        setFilter,
        changed,
        localChanges,
        changedActions,
        changedDirs,
        tree,
        effectiveOpen,
        toggleDir,
        revealPath,
        reload,
        collapseAll,
    } = useFileTree({ repo, branch, localRoot, changes });
    const {
        selected,
        tabs,
        previewTab,
        setPreviewTab,
        view,
        setView,
        content,
        draft,
        setDraft,
        typing,
        revealAt,
        baseline,
        saveError,
        proposed,
        base,
        fileError,
        image,
        editable,
        openFile,
        save,
        moveTab,
        isDirty,
        closeTab,
        closeTabs,
        discardTabs,
        addTabs,
        confirmDialog,
    } = useFileSession({
        repo,
        branch,
        localRoot,
        paths,
        changed,
        openRequest,
        isPreviewTabEnabled: editorOptions.previewTabs,
        isAutoSaveEnabled: editorOptions.autoSave,
    });

    useEffect(() => {
        onFilesReport?.(tabs, previewTab);
    }, [tabs, previewTab, onFilesReport]);

    useEffect(() => {
        if (localChanges.files !== null) {
            onGitChanges?.(localChanges.files);
        }
    }, [localChanges.files, onGitChanges]);

    const isRestored = useRef(false);

    useEffect(() => {
        if (isRestored.current || restoreTabs === undefined || paths === null) {
            return;
        }

        isRestored.current = true;

        const [first, ...rest] = restoreTabs().filter((path) =>
            paths.includes(path),
        );

        if (first !== undefined) {
            void openFile(first).then(() => {
                // * Tabs kept from the last run are kept tabs, not previews.
                setPreviewTab(null);
                addTabs(rest);
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the tree is known
    }, [paths]);

    const [seenCloseRequest, setSeenCloseRequest] = useState(closeRequest);

    if (closeRequest !== seenCloseRequest) {
        setSeenCloseRequest(closeRequest);

        if (closeRequest !== null) {
            void closeTab(closeRequest.path);
        }
    }

    const [seenPinRequest, setSeenPinRequest] = useState(pinRequest);
    // * A file asked to be kept before it was open (an auto tab): kept once the viewer has opened it as its preview.
    const [pendingPin, setPendingPin] = useState<string | null>(null);

    if (pinRequest !== seenPinRequest) {
        setSeenPinRequest(pinRequest);

        if (pinRequest !== null) {
            if (previewTab === pinRequest.path) {
                setPreviewTab(null);
            } else if (!tabs.includes(pinRequest.path)) {
                setPendingPin(pinRequest.path);
            }
        }
    }

    if (pendingPin !== null && previewTab === pendingPin) {
        setPendingPin(null);
        setPreviewTab(null);
    }

    useEffect(() => {
        if (revealRequest === null) {
            return;
        }

        setView('files');
        // * The tree opens the parents of a path: a child of the folder opens the folder itself too.
        revealPath(`${revealRequest.path}/-`);

        const frame = requestAnimationFrame(() =>
            document
                .querySelector(
                    `[role="treeitem"][data-path="${CSS.escape(revealRequest.path)}"]`,
                )
                ?.scrollIntoView({ block: 'nearest' }),
        );

        return () => cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
    }, [revealRequest]);

    // * Blame lines belong to the saved text: unsaved edits (typed or by the AI) hide the note.
    const isBlameVisible = draft === null && typing === null;

    useEffect(() => {
        onActiveFile?.(selected);
    }, [selected, onActiveFile]);

    const [marked, setMarked] = useState<Set<string>>(new Set());

    // * The open file is shown in the tree: its folders open and its row scrolls into view.
    useEffect(() => {
        if (selected === null) {
            return;
        }

        revealPath(selected);

        const frame = requestAnimationFrame(() =>
            document
                .querySelector(
                    `[role="treeitem"][data-path="${CSS.escape(selected)}"]`,
                )
                ?.scrollIntoView({ block: 'nearest' }),
        );

        return () => cancelAnimationFrame(frame);
    }, [selected, revealPath]);

    useEffect(() => {
        onMarkedFiles?.([...marked]);
    }, [marked, onMarkedFiles]);
    return {
        isFullscreen,
        copyPath,
        layoutRef,
        sizingWidth,
        fileWidth,
        changesWidth,
        treeWidth,
        localRoot,
        sourceName,
        cursorStore,
        editorOptions,
        setEditorOption,
        paths,
        error,
        filter,
        setFilter,
        changed,
        localChanges,
        changedActions,
        changedDirs,
        tree,
        effectiveOpen,
        toggleDir,
        reload,
        collapseAll,
        selected,
        tabs,
        previewTab,
        setPreviewTab,
        view,
        setView,
        content,
        draft,
        setDraft,
        typing,
        revealAt,
        baseline,
        saveError,
        proposed,
        base,
        fileError,
        image,
        editable,
        openFile,
        save,
        moveTab,
        isDirty,
        closeTab,
        closeTabs,
        discardTabs,
        confirmDialog,
        isBlameVisible,
        marked,
        setMarked,
    };
}
