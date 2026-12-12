import { toast } from 'sonner';

import { FileIcon } from '@/components/ai-chat/file-icon';

import { useFullscreen } from '@/hooks/use-fullscreen';

import { ide } from '@/lib/ide';

import { t } from '@/lib/i18n';

import { getCurrentWebview } from '@tauri-apps/api/webview';

import { useEffect, useRef, useState } from 'react';

import type { KeyboardEvent } from 'react';

import { Field } from '@/components/form';

import type { FileActions } from '@/components/ai-chat/file-context-menu';

import { type TreePanel, DRAG_POSITION_IN_POINTS } from './tree-panel';

export function useTreePanelModel({
    hasWindowButtons = true,
    placement,
    repo,
    isLocal,
    onReload,
    openDirs,
    onToggle,
    selected,
    onSelect,
    actions,
    closed,
    onClosedChange,
    createRequest,
}: Parameters<typeof TreePanel>[0]) {
    const filterInput = useRef<HTMLInputElement>(null);
    const [ownClosed, setOwnClosed] = useState(false);
    const isClosed = closed ?? ownClosed;
    const setIsClosed = onClosedChange ?? setOwnClosed;
    // * Closing keeps the full column mounted while it slides out (no wait with reduced motion).
    const [previousClosed, setPreviousClosed] = useState(isClosed);
    const [isLeaving, setIsLeaving] = useState(false);

    if (previousClosed !== isClosed) {
        setPreviousClosed(isClosed);
        setIsLeaving(
            isClosed &&
                !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        );
    }

    useEffect(() => {
        if (!isLeaving) {
            return;
        }

        const timer = window.setTimeout(() => setIsLeaving(false), 300);

        return () => window.clearTimeout(timer);
    }, [isLeaving]);

    const onLeft = placement.placement === 'left';
    const isFloating = placement.placement === 'float';
    // * Where a new file or folder is being named (folder: empty is the project root), and the name typed so far.
    const [creating, setCreating] = useState<{
        folder: string;
        isFolder: boolean;
    } | null>(null);
    const [newName, setNewName] = useState('');
    const localRoot = repo.startsWith('local:') ? repo.slice(6) : null;

    // * Relative path of the entry marked by "Copy", waiting to be pasted; forgotten when the project changes.
    const [copiedPath, setCopiedPath] = useState<string | null>(null);
    const [copiedRoot, setCopiedRoot] = useState(localRoot);

    if (copiedRoot !== localRoot) {
        setCopiedRoot(localRoot);
        setCopiedPath(null);
    }

    const isFullscreen = useFullscreen() || !hasWindowButtons;
    const rows = useRef<HTMLDivElement>(null);
    // * Latest values for the drop listener, which is set up once per project.
    const reloadRef = useRef(onReload);

    useEffect(() => {
        reloadRef.current = onReload;
    }, [onReload]);

    // * Files dragged in from outside the app: dropped on a folder (or on a file: its folder, or on the empty area: the project root) they are copied there.
    useEffect(() => {
        if (localRoot === null || isClosed) {
            return;
        }

        // * The drop position is physical pixels, except on macOS where wry reports it in points (already the CSS pixels).
        const scale = DRAG_POSITION_IN_POINTS ? 1 : window.devicePixelRatio;
        const target = (x: number, y: number) => {
            const element = document.elementFromPoint(x / scale, y / scale);

            if (element === null || !rows.current?.contains(element)) {
                return null;
            }

            const item = element.closest<HTMLElement>('li[data-path]');

            if (item === null) {
                return { folder: '', item: null };
            }

            const path = item.dataset.path ?? '';

            return item.hasAttribute('aria-expanded')
                ? { folder: path, item }
                : {
                      folder: path.split('/').slice(0, -1).join('/'),
                      item: null,
                  };
        };
        const clearHighlight = () =>
            rows.current
                ?.querySelectorAll('[data-drop-target]')
                .forEach((item) => item.removeAttribute('data-drop-target'));
        let cancelled = false;
        let stop: (() => void) | null = null;

        void getCurrentWebview()
            .onDragDropEvent(({ payload }) => {
                if (payload.type === 'leave') {
                    clearHighlight();

                    return;
                }

                if (payload.type === 'drop') {
                    clearHighlight();
                } else if (
                    payload.type !== 'over' &&
                    payload.type !== 'enter'
                ) {
                    return;
                }

                const hit = target(payload.position.x, payload.position.y);

                if (payload.type !== 'drop') {
                    clearHighlight();
                    hit?.item?.setAttribute('data-drop-target', '');

                    return;
                }

                if (hit === null || payload.paths.length === 0) {
                    return;
                }

                ide.workspaceImport(hit.folder, payload.paths, localRoot)
                    .then((created) => {
                        reloadRef.current();

                        // * The backend skips what it cannot copy (link, closed folder, too large) and still answers; the gap is told.
                        const skipped = payload.paths.length - created.length;

                        toast.success(
                            skipped > 0
                                ? t('tree_panel.imported_partial', {
                                      count: created.length,
                                      skipped,
                                  })
                                : t('tree_panel.imported', {
                                      count: created.length,
                                  }),
                        );
                    })
                    .catch((caught) =>
                        toast.error(
                            t(
                                typeof caught === 'string'
                                    ? caught
                                    : 'common.something_went_wrong',
                            ),
                        ),
                    );
            })
            .then((unlisten) => {
                if (cancelled) {
                    unlisten();
                } else {
                    stop = unlisten;
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
            stop?.();
        };
    }, [localRoot, isClosed]);

    const startCreate = (folder: string, isFolder: boolean) => {
        setNewName('');
        setCreating({ folder, isFolder });

        // * The folder opens so the name row shows inside it.
        if (folder !== '' && !openDirs.has(folder)) {
            onToggle(folder);
        }
    };

    // * A new request (not the first value) starts naming an entry at the root; a closed tree opens so the name row shows.
    const [seenCreateRequest, setSeenCreateRequest] = useState(createRequest);

    if (createRequest !== seenCreateRequest) {
        setSeenCreateRequest(createRequest);

        if (createRequest != null && isLocal) {
            startCreate('', createRequest.isFolder);
            setIsClosed(false);
        }
    }

    const submitCreate = async () => {
        const name = newName.trim();

        if (creating === null || name === '') {
            setCreating(null);

            return;
        }

        if (name.includes('/')) {
            toast.error(t('common.name_has_slash'));

            return;
        }

        try {
            const created = await ide.workspaceCreate(
                creating.folder,
                name,
                creating.isFolder,
                localRoot ?? undefined,
            );

            setCreating(null);
            onReload();

            if (!creating.isFolder) {
                onSelect(created);
            }
        } catch (caught) {
            toast.error(
                t(
                    typeof caught === 'string'
                        ? caught
                        : 'common.something_went_wrong',
                ),
            );
        }
    };

    const createRow = (depth: number) => (
        <li key="new-entry" role="none">
            <form
                // * Focused a moment after it appears, once the menu that opened it has finished giving the focus back.
                ref={(form) => {
                    if (form !== null) {
                        window.setTimeout(
                            () => form.querySelector('input')?.focus(),
                            60,
                        );
                    }
                }}
                onSubmit={(event) => {
                    event.preventDefault();
                    void submitCreate();
                }}
                style={{ paddingLeft: `${depth * 12 + 8 + 20}px` }}
                className="flex items-center gap-1.5 py-0.5 pr-2"
            >
                <FileIcon name={newName} dir={creating?.isFolder ?? false} />
                <Field
                    name="new-entry-name"
                    className="min-w-0 flex-1 [&_input]:h-7 [&_input]:text-sm"
                    value={newName}
                    autoComplete="off"
                    aria-label={
                        creating?.isFolder
                            ? t('common.new_folder_name')
                            : t('common.new_file_name')
                    }
                    onChange={(event) => setNewName(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            setCreating(null);
                        }
                    }}
                    onBlur={() => setCreating(null)}
                />
            </form>
        </li>
    );
    const pasteEntry = async (folder: string) => {
        if (copiedPath === null || localRoot === null) {
            return;
        }

        try {
            await ide.workspaceCopy(copiedPath, folder, localRoot);
            onReload();

            // * The folder opens so the pasted copy shows inside it.
            if (folder !== '' && !openDirs.has(folder)) {
                onToggle(folder);
            }
        } catch (caught) {
            toast.error(
                t(
                    typeof caught === 'string'
                        ? caught
                        : 'common.something_went_wrong',
                ),
            );
        }
    };
    // * Ctrl/Cmd+C and Ctrl/Cmd+V on the tree: the focused row, else the selected file, is copied; pasting goes into the focused folder, the parent folder of a file, or the project root.
    const handleTreeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const key = event.key.toLowerCase();

        if (
            !(event.metaKey || event.ctrlKey) ||
            event.altKey ||
            event.shiftKey ||
            (key !== 'c' && key !== 'v') ||
            localRoot === null
        ) {
            return;
        }

        const target = event.target as HTMLElement;

        if (
            target.closest('input, textarea, select, [contenteditable]') !==
            null
        ) {
            return;
        }

        const row = target.closest<HTMLElement>('button[data-path]');
        const path = row?.dataset.path ?? selected;
        const isFolder =
            row !== null && row !== undefined && 'folder' in row.dataset;

        if (key === 'c') {
            if (path === null || path === '') {
                return;
            }

            event.preventDefault();
            setCopiedPath(path);

            return;
        }

        if (copiedPath === null) {
            return;
        }

        event.preventDefault();
        void pasteEntry(
            path === null
                ? ''
                : isFolder
                  ? path
                  : path.split('/').slice(0, -1).join('/'),
        );
    };
    // * Menus of the rows (and the empty area) start entries through the shared actions.
    const treeActions: FileActions = {
        ...actions,
        create: isLocal ? startCreate : undefined,
        copyEntry: localRoot === null ? undefined : setCopiedPath,
        paste:
            localRoot === null
                ? undefined
                : (folder) => void pasteEntry(folder),
        canPaste: copiedPath !== null,
    };
    return {
        filterInput,
        isClosed,
        setIsClosed,
        isLeaving,
        onLeft,
        isFloating,
        creating,
        copiedPath,
        isFullscreen,
        rows,
        startCreate,
        createRow,
        pasteEntry,
        handleTreeKeyDown,
        treeActions,
    };
}
