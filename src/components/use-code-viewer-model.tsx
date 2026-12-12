import { t } from '@/lib/i18n';
import { useCodeViewerSession } from './use-code-viewer-session';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { FileActions } from '@/components/ai-chat/file-context-menu';

import { toast } from 'sonner';

import { api } from '@/lib/api';

import { ide } from '@/lib/ide';

import { useConfirm } from '@/hooks/use-confirm';

import type { AskReference } from '@/components/code-viewer/types/ask';

import { useAiEdit } from '@/components/code-viewer/hooks/use-ai-edit';

import { useBlame } from '@/components/code-viewer/hooks/use-blame';

import {
    isOnScreen,
    useQuickOpenShortcut,
    useSaveShortcut,
} from '@/components/code-viewer/hooks/use-keyboard-shortcuts';

import { useStableCallback } from '@/components/code-viewer/hooks/use-stable-callback';
import { type CodeViewer } from './code-viewer';

export function useCodeViewerModel({
    repo,
    repos,
    onViewRepo,
    headerActions,
    branch = null,
    changes,
    openRequest = null,
    changesRequest = 0,
    onAsk,
    onInlineAsk,
    onShowHistory,
    assistant,
    onChangesUpdate,
    aiSelection,
    onActiveFile,
    onEditorVisible,
    onSendReviewNote,
    chatCollapsed = false,
    fillsColumn = false,
    active = true,
    tabsStart,
    treeToolbarInfo,
    tabsEnd,
    treePlacement,
    treeClosed,
    widthBudget,
    onTreeClosedChange,
    alwaysShowEditor = false,
    onAttachFile,
    onMarkedFiles,
    hasWindowButtons = true,
    onFilesReport,
    onGitChanges,
    closeRequest = null,
    pinRequest = null,
    revealRequest = null,
    restoreTabs,
}: Parameters<typeof CodeViewer>[0]) {
    const {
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
    } = useCodeViewerSession({
        repo,
        repos,
        onViewRepo,
        headerActions,
        branch,
        changes,
        openRequest,
        changesRequest,
        onAsk,
        onInlineAsk,
        onShowHistory,
        assistant,
        onChangesUpdate,
        aiSelection,
        onActiveFile,
        onEditorVisible,
        onSendReviewNote,
        chatCollapsed,
        fillsColumn,
        active,
        tabsStart,
        treeToolbarInfo,
        tabsEnd,
        treePlacement,
        treeClosed,
        widthBudget,
        onTreeClosedChange,
        alwaysShowEditor,
        onAttachFile,
        onMarkedFiles,
        hasWindowButtons,
        onFilesReport,
        onGitChanges,
        closeRequest,
        pinRequest,
        revealRequest,
        restoreTabs,
    });

    // * A markdown file can be read rendered instead of as code (resets when another file opens).
    const [preview, setPreview] = useState(true);
    const isMarkdown = /\.(md|markdown)$/i.test(selected ?? '');

    useEffect(() => setPreview(true), [selected]);

    const blame = useBlame({
        root: localRoot,
        path: selected,
        content,
        isActive:
            proposed === null && image === null && !(preview && isMarkdown),
    });

    const {
        pendingEdit,
        appliedEdit,
        boxHost,
        revealed,
        deciding,
        decideEdit,
    } = useAiEdit({
        repo,
        localRoot,
        selected,
        proposed,
        base,
        content,
        changes,
        openFile,
        onChangesUpdate,
    });

    // * Marks where this viewer sits in the page, so its window-wide shortcuts know whether it is on screen.
    const viewerMarker = useRef<HTMLSpanElement>(null);

    // * Cmd/Ctrl+S: applies the AI's edit when one is waiting, else saves now.
    useSaveShortcut(
        viewerMarker,
        selected,
        () => void (pendingEdit !== undefined ? decideEdit('apply') : save()),
    );

    const [wasActive, setWasActive] = useState(active);

    if (active !== wasActive) {
        setWasActive(active);

        if (active) {
            setView('files');
        }
    }

    // * A bump of the counter (not its first value) opens the Changes view.
    const [seenChangesRequest, setSeenChangesRequest] =
        useState(changesRequest);

    if (changesRequest !== seenChangesRequest) {
        setSeenChangesRequest(changesRequest);

        if (localRoot !== null) {
            setView('changes');
        }
    }

    // * The options menu asks the tree to name a new file or folder at the root (a new object per request).
    const [createRequest, setCreateRequest] = useState<{
        isFolder: boolean;
    } | null>(null);
    const requestCreate = (isFolder: boolean) => {
        setView('files');
        setCreateRequest({ isFolder });
    };

    const showChanges = localRoot !== null && view === 'changes';
    const editorVisible = selected !== null || showChanges;
    // * The chat is folded away, or the host sizes the column: the open file or change list takes the room, so no empty gap is left.
    const isFilling = (chatCollapsed || fillsColumn) && editorVisible;
    // * No file open: the editor column stays as a small empty state; the chat keeps the rest of the width.
    const showEmpty = alwaysShowEditor && !editorVisible && treeClosed !== true;

    useEffect(() => {
        onEditorVisible?.(editorVisible);
    }, [editorVisible, onEditorVisible]);

    // * Cmd/Ctrl+P: find a file by name (while this viewer is on screen).
    const [quickOpen, setQuickOpen] = useState(false);
    const openQuickOpen = useCallback(() => setQuickOpen(true), []);

    useQuickOpenShortcut(viewerMarker, openQuickOpen);

    // * Shift+Cmd/Ctrl+Y: shows or hides the file tree (when the host holds its closed state).
    useEffect(() => {
        if (onTreeClosedChange === undefined) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (
                (event.metaKey || event.ctrlKey) &&
                event.shiftKey &&
                event.key.toLowerCase() === 'y' &&
                isOnScreen(viewerMarker)
            ) {
                event.preventDefault();
                onTreeClosedChange(treeClosed !== true);
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [treeClosed, onTreeClosedChange]);

    // * Set by the editor: asks about its selection (the whole file when nothing is selected).
    const askTrigger = useRef<(() => void) | null>(null);
    // * The right-click menu of every file row (tree and change list) and of the open-file tabs shares these.
    // * The file whose new name is being asked (null: none).
    const [renaming, setRenaming] = useState<string | null>(null);
    const { confirm: confirmRemove, dialog: removeDialog } = useConfirm();
    // * Deletes for good after asking; the tabs of what was deleted close without saving, then the tree is read again.
    const removeEntry = useStableCallback(
        async (path: string, isFolder: boolean) => {
            if (localRoot === null) {
                return;
            }

            const isConfirmed = await confirmRemove({
                title: t('file_context_menu.delete_title', {
                    name: path.split('/').pop() ?? path,
                }),
                description: isFolder
                    ? t('file_context_menu.delete_folder_description')
                    : t('file_context_menu.delete_file_description'),
                action: t('common.delete'),
            });

            if (!isConfirmed) {
                return;
            }

            try {
                await ide.workspaceDelete(path, localRoot);
                discardTabs(
                    (openPath) =>
                        openPath === path || openPath.startsWith(`${path}/`),
                );
                reload();
            } catch (caught) {
                toast.error(
                    t(
                        typeof caught === 'string'
                            ? caught
                            : 'common.something_went_wrong',
                    ),
                );
            }
        },
    );
    const fileActions: FileActions = useMemo(
        () => ({
            copy: (path) => {
                const isAbsolute = /^(?:[/\\]|[a-z]:[/\\])/i.test(path);
                void copyPath(
                    localRoot !== null && !isAbsolute
                        ? `${localRoot.replace(/[/\\]+$/, '')}/${path.replace(/^\.\//, '')}`
                        : path,
                );
            },
            copyName: (path) => {
                void copyPath(path.split('/').pop() ?? path);
            },
            rename: localRoot === null ? undefined : setRenaming,
            remove: localRoot === null ? undefined : removeEntry,
            history: localRoot === null ? undefined : onShowHistory,
            ask: onAsk
                ? (path) =>
                      onAsk({ path, startLine: 0, endLine: 0, text: path })
                : undefined,
        }),
        [copyPath, onAsk, localRoot, onShowHistory, removeEntry],
    );

    // * Stable handlers: the tab bar and the tree rows are memoized, so typing in the editor does not re-render them.
    // * The tab is closed first (that saves what was typed), the file renamed, the tree read again and the file opened under its new name.
    const renameFile = useStableCallback(
        async (path: string, newName: string) => {
            const wasOpen = tabs.includes(path);

            await closeTab(path);

            const { data } = await api.post<string>('/ai-chat/local/rename', {
                root: localRoot,
                path,
                newName,
            });

            reload();

            if (wasOpen) {
                void openFile(data);
            }
        },
    );
    // * A definition in another file: the file opens and the editor scrolls to its line.
    const [jump, setJump] = useState<{
        path: string;
        line: number;
        id: number;
    } | null>(null);
    const openDefinition = useStableCallback((path: string, line: number) => {
        setJump({ path, line, id: Date.now() });
        void openFile(path);
    });
    const openPath = useStableCallback((path: string) => void openFile(path));
    const selectInTree = useStableCallback((path: string) => {
        // * Keeps the same set when nothing is marked, so the tree rows do not see a new prop on every click.
        setMarked((current) => (current.size === 0 ? current : new Set()));
        void openFile(path);
    });
    const markInTree = useStableCallback((path: string) =>
        setMarked((current) => {
            const next = new Set(current);

            // * The open file joins the first Cmd/Ctrl+click, so a selection starts from what is on screen.
            if (current.size === 0 && selected !== null) {
                next.add(selected);
            }

            if (!next.delete(path)) {
                next.add(path);
            }

            return next;
        }),
    );
    const closeOnePath = useStableCallback(closeTab);
    const closeManyPaths = useStableCallback(closeTabs);
    const moveOnePath = useStableCallback(moveTab);
    const keepPreviewTab = useCallback(
        () => setPreviewTab(null),
        [setPreviewTab],
    );
    // * A string key keeps the set of unsaved tabs the same object until it really changes.
    const dirtyKey = tabs.filter(isDirty).join('\n');
    const dirtyPaths = useMemo(
        () => new Set(dirtyKey === '' ? [] : dirtyKey.split('\n')),
        [dirtyKey],
    );

    // * The chat may be squeezed out by a wide file: give it its 22rem back before it takes the snippet.
    const askFromEditor = onAsk
        ? (reference: AskReference) => {
              fileWidth.shrinkTo(
                  sizingWidth -
                      352 -
                      96 -
                      (treeClosed === true ? 0 : treeWidth.width),
              );
              onAsk(reference);
          }
        : undefined;
    return {
        isFullscreen,
        layoutRef,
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
        save,
        confirmDialog,
        isBlameVisible,
        marked,
        preview,
        setPreview,
        isMarkdown,
        blame,
        pendingEdit,
        appliedEdit,
        boxHost,
        revealed,
        deciding,
        decideEdit,
        viewerMarker,
        createRequest,
        requestCreate,
        showChanges,
        editorVisible,
        isFilling,
        showEmpty,
        quickOpen,
        setQuickOpen,
        openQuickOpen,
        askTrigger,
        renaming,
        setRenaming,
        removeDialog,
        fileActions,
        renameFile,
        jump,
        openDefinition,
        openPath,
        selectInTree,
        markInTree,
        closeOnePath,
        closeManyPaths,
        moveOnePath,
        keepPreviewTab,
        dirtyPaths,
        askFromEditor,
    };
}
