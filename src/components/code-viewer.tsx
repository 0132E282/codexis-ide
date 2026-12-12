import type { AssistantIdentity } from '@/components/ai-chat/assistant-avatar';
import { QuickOpen } from '@/components/ai-chat/quick-open';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { ChangesPanel } from '@/components/code-viewer/components/changes-panel';
import { EditorBody } from '@/components/code-viewer/components/editor-body';
import { EditorOptionsMenu } from '@/components/code-viewer/components/editor-options-menu';
import { EditorToolbar } from '@/components/code-viewer/components/editor-toolbar';
import { FileTabs } from '@/components/code-viewer/components/file-tabs';
import { RenameDialog } from '@/components/code-viewer/components/rename-dialog';
import { TreePanel } from '@/components/code-viewer/components/tree-panel';
import type {
    AskReference,
    InlineAskHandler,
} from '@/components/code-viewer/types/ask';
import { Button } from '@/components/ui/button';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { t } from '@/lib/i18n';
import { type AgentSelection } from '@/lib/ide';
import { cn } from '@/lib/utils';
import type { AiChatProposal } from '@/types';
import { FilePlus2, FolderOpen, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCodeViewerModel } from './use-code-viewer-model';

/** * Code viewer of the selected project: file tree on the right, the open file (editable for local projects) on the left. */
export function CodeViewer({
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
}: {
    /** * The project whose files are shown. */
    repo: string;
    /** * Every project picked for the chat; with more than one the header offers a dropdown to switch. */
    repos: string[];
    onViewRepo: (repo: string) => void;
    /** * Extra buttons in the tree header (branch and Terminal), next to the project name. */
    headerActions?: ReactNode;
    /** The account menu button, drawn next to the tree filter. */
    /** * GitHub branch to browse (null: the default one). */
    branch?: string | null;
    /** * Files the AI changed in this conversation (shown with M/A marks and a diff). */
    changes: AiChatProposal[];
    /** * A file to open right away (clicked in an edit proposal of the chat). */
    openRequest?: { repo: string; path: string; id: number } | null;
    /** * Counter the host bumps to switch to the Changes view (local projects only). */
    changesRequest?: number;
    /** * The person picked lines and chose "Chat với AI": the chat takes them as a reference. */
    onAsk?: (reference: AskReference) => void;
    /** * "Chat với AI về đoạn này" answers in a comment box under the lines: asks about them and returns the answer (the same conversation continues with `conversation`). */
    onInlineAsk?: InlineAskHandler;
    /** * "Lịch sử tệp": shows the git history of this file (missing: the menu entry is hidden). */
    onShowHistory?: (path: string) => void;
    /** * Name and avatar of the assistant, shown on the answers of the comment box. */
    assistant?: AssistantIdentity;
    /** The AI and model picked in the chat for writing a commit message. */
    aiSelection?: AgentSelection;
    /** * An answer's edits changed state (applied or dropped from the header tick): the page's list of changes follows. */
    onChangesUpdate?: (proposals: AiChatProposal[]) => void;
    /** * The file open in the viewer changed (null: none): the chat tags it by itself. */
    onActiveFile?: (path: string | null) => void;
    /** * Whether the editor column (an open file or the change list) is showing; false leaves its room to the host. */
    onEditorVisible?: (visible: boolean) => void;
    /** Sends a private review note to the current session, contextualized to the changed file. */
    onSendReviewNote?: (path: string, note: string) => void;
    /** The chat is closed; when it opens again the columns make room for it. */
    chatCollapsed?: boolean;
    /** The host gives the viewer a column of its own width (a group of chats): an open file or the change list takes all of it next to the tree, and the host's handle sizes it. */
    fillsColumn?: boolean;
    /** The project of this viewer is the one shown: coming back to it opens the file tree, not the change list left from before. */
    active?: boolean;
    /** Buttons pinned to the left end of the tab bar. */
    tabsStart?: ReactNode;
    /** Drawn after the tools in the file tree's toolbar (the project's branch and folder). */
    treeToolbarInfo?: ReactNode;
    /** Buttons pinned to the right end of the tab bar. */
    tabsEnd?: ReactNode;
    /** Left or right of the editor; the owner also moves the whole file area in front of the chat when it is left. */
    treePlacement: ReturnType<typeof usePanelPlacement>;
    /** The host holds whether the file tree is closed (and draws the button that opens it). */
    treeClosed?: boolean;
    /** Whole workspace width when this viewer shares an outer layout with the chat. */
    widthBudget?: number;
    onTreeClosedChange?: (closed: boolean) => void;
    /** The editor column is always there: with no file open it shows an empty state instead of hiding. */
    alwaysShowEditor?: boolean;
    /** Double click on a file of the tree: the chat attaches it (path inside the project). */
    onAttachFile?: (path: string) => void;
    /** * Files picked together with Cmd/Ctrl+click (empty: none): the chat tags all of them. */
    onMarkedFiles?: (paths: string[]) => void;
    /** The native window buttons overlay the top-left of the window (the main window); false in a window with the standard frame, so no room is kept for them. */
    hasWindowButtons?: boolean;
    /** The open file tabs and the preview tab changed: the titlebar strip lists the same files. */
    onFilesReport?: (tabs: string[], preview: string | null) => void;
    /** The project's changed files as git sees them (the same list the tree marks). */
    onGitChanges?: (
        files: { path: string; status: string; added: number | null }[],
    ) => void;
    /** A file tab closed from outside (the titlebar strip); `id` changes per request. */
    closeRequest?: { path: string; id: number } | null;
    /** A preview tab kept from outside (double-click in the strip). */
    pinRequest?: { path: string; id: number } | null;
    /** A folder to open and show in the tree (a breadcrumb segment). */
    revealRequest?: { path: string; id: number } | null;
    /** Files reopened as tabs on the first mount (the tabs of the last run); only the first is loaded. */
    restoreTabs?: () => string[];
}) {
    const {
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
    } = useCodeViewerModel({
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

    // * File tree: the explorer column, on the right of the editor unless moved to the left.
    const treePanel = (
        <TreePanel
            placement={treePlacement}
            closed={treeClosed}
            onClosedChange={onTreeClosedChange}
            createRequest={createRequest}
            sourceName={sourceName}
            treeWidth={treeWidth}
            hasWindowButtons={hasWindowButtons}
            hasAdjacentPanel={editorVisible}
            repo={repo}
            repos={repos}
            onViewRepo={onViewRepo}
            headerActions={headerActions}
            toolbarInfo={treeToolbarInfo}
            isLocal={localRoot !== null}
            view={view}
            onViewChange={setView}
            changedFileCount={(localChanges.files ?? []).length}
            filter={filter}
            onFilterChange={setFilter}
            onCollapseAll={collapseAll}
            onReload={reload}
            paths={paths}
            error={error}
            tree={tree}
            openDirs={effectiveOpen}
            onToggle={toggleDir}
            selected={selected}
            onSelect={selectInTree}
            marked={marked}
            onMark={markInTree}
            onAttach={onAttachFile}
            changed={changedActions}
            changedDirs={changedDirs}
            actions={fileActions}
        />
    );

    return (
        <>
            <div ref={layoutRef} className="flex min-h-0 min-w-0 flex-1">
                <span ref={viewerMarker} hidden />
                {confirmDialog}
                {removeDialog}
                {treePlacement.placement === 'left' && treePanel}
                <RenameDialog
                    path={renaming}
                    onClose={() => setRenaming(null)}
                    onRename={renameFile}
                />
                <QuickOpen
                    open={quickOpen}
                    onOpenChange={setQuickOpen}
                    paths={paths ?? []}
                    onPick={selectInTree}
                />
                {/* * Open file: its own column between the chat and the tree. */}
                {showChanges && localRoot !== null && (
                    <ChangesPanel
                        localRoot={localRoot}
                        branch={branch}
                        localChanges={localChanges}
                        aiSelection={aiSelection}
                        actions={fileActions}
                        onOpenFile={openPath}
                        onSendReviewNote={onSendReviewNote}
                        width={changesWidth}
                        isFilling={isFilling}
                        startInset={
                            tabsStart !== undefined &&
                            (treePlacement.placement !== 'left' ||
                                treeClosed === true) &&
                            !isFullscreen
                        }
                        edge={
                            treePlacement.placement === 'left'
                                ? 'trailing'
                                : 'leading'
                        }
                    />
                )}
                {selected !== null && !showChanges && (
                    <section
                        aria-label={t('code_viewer.file_content')}
                        style={
                            isFilling ? undefined : { width: fileWidth.width }
                        }
                        className={cn(
                            '@container relative hidden min-h-0 max-w-full min-w-0 flex-col overflow-hidden lg:flex [&>*]:@max-[10rem]:hidden',
                            // * With its own width it still gives way when the room is smaller (a group of chats, a wide column): it would spill over the chat otherwise.
                            isFilling ? 'flex-1' : 'shrink',
                            treePlacement.placement !== 'left' && 'border-l',
                        )}
                    >
                        {!isFilling && (
                            <ResizeHandle
                                label={t('code_viewer.resize_file_panel')}
                                className={
                                    treePlacement.placement === 'left'
                                        ? 'right-0 left-auto w-4 translate-x-0'
                                        : 'w-4 translate-x-0'
                                }
                                {...fileWidth.handleProps}
                            />
                        )}
                        <FileTabs
                            tabs={tabs}
                            selected={selected}
                            previewTab={previewTab}
                            dirtyPaths={dirtyPaths}
                            actions={fileActions}
                            tabsStart={tabsStart}
                            tabsEnd={tabsEnd}
                            tools={
                                <EditorToolbar
                                    preview={preview}
                                    onPreviewChange={setPreview}
                                    showPreviewSwitch={
                                        isMarkdown &&
                                        content !== null &&
                                        proposed === null
                                    }
                                    pendingEdit={pendingEdit}
                                    appliedEdit={appliedEdit}
                                    deciding={deciding}
                                    onDecide={(kind) => void decideEdit(kind)}
                                    showAsk={
                                        Boolean(onInlineAsk) &&
                                        content !== null &&
                                        proposed === null &&
                                        image === null &&
                                        !(preview && isMarkdown)
                                    }
                                    assistant={assistant}
                                    onAskTrigger={() => askTrigger.current?.()}
                                    showBlame={
                                        localRoot !== null &&
                                        content !== null &&
                                        proposed === null &&
                                        image === null &&
                                        !(preview && isMarkdown)
                                    }
                                    blameEnabled={blame.enabled}
                                    cursorStore={cursorStore}
                                    showCursor={
                                        content !== null &&
                                        proposed === null &&
                                        image === null &&
                                        !(preview && isMarkdown)
                                    }
                                    onBlameChange={blame.setEnabled}
                                    optionsMenu={
                                        <EditorOptionsMenu
                                            options={editorOptions}
                                            onOptionChange={setEditorOption}
                                            onQuickOpen={openQuickOpen}
                                            onCreate={
                                                localRoot !== null
                                                    ? requestCreate
                                                    : undefined
                                            }
                                            treeClosed={treeClosed}
                                            onTreeClosedChange={
                                                onTreeClosedChange
                                            }
                                            treePlacement={treePlacement}
                                            canCollapseAll={
                                                effectiveOpen.size > 0
                                            }
                                            onCollapseAll={collapseAll}
                                        />
                                    }
                                />
                            }
                            onOpen={openPath}
                            onClose={closeOnePath}
                            onCloseMany={closeManyPaths}
                            onMove={moveOnePath}
                            onKeepPreview={keepPreviewTab}
                        />

                        {saveError !== null && (
                            <p
                                role="alert"
                                className="border-b px-3 py-1.5 text-xs text-destructive"
                            >
                                {saveError}
                            </p>
                        )}
                        {/* * The comment boxes float in this layer: it stays put while the file reloads, so a box survives the diff opening. */}
                        <div
                            ref={boxHost}
                            className="relative flex min-h-0 flex-1 flex-col"
                        >
                            <EditorBody
                                selected={selected}
                                fileError={fileError}
                                content={content}
                                image={image}
                                preview={preview}
                                isMarkdown={isMarkdown}
                                proposed={proposed}
                                base={base}
                                editable={editable}
                                typing={typing}
                                draft={draft}
                                revealAt={
                                    jump !== null && jump.path === selected
                                        ? {
                                              line: jump.line,
                                              count: 1,
                                              id: jump.id,
                                          }
                                        : revealAt
                                }
                                languageServer={{
                                    root: localRoot,
                                    onOpenDefinition: openDefinition,
                                }}
                                revealed={revealed}
                                baseline={baseline}
                                blame={isBlameVisible ? blame.lines : null}
                                editorOptions={editorOptions}
                                cursorStore={cursorStore}
                                boxHost={boxHost}
                                assistant={assistant}
                                askTrigger={askTrigger}
                                onPreviewChange={setPreview}
                                onDraftChange={setDraft}
                                // * Ctrl/Cmd+S: applies the AI's edit when one is waiting, else saves the typed text now.
                                onSave={() =>
                                    void (pendingEdit !== undefined &&
                                    revealed === null
                                        ? decideEdit('apply')
                                        : save())
                                }
                                onInlineAsk={onInlineAsk}
                                onAsk={askFromEditor}
                            />
                        </div>
                    </section>
                )}
                {showEmpty && (
                    <section
                        aria-label={t('code_viewer.file_content')}
                        style={{ width: fileWidth.width }}
                        className={cn(
                            'relative hidden min-h-0 max-w-full shrink-0 flex-col overflow-hidden lg:flex',
                            treePlacement.placement !== 'left' && 'border-l',
                        )}
                    >
                        <ResizeHandle
                            label={t('code_viewer.resize_file_panel')}
                            className={
                                treePlacement.placement === 'left'
                                    ? 'right-0 left-auto w-4 translate-x-0'
                                    : 'w-4 translate-x-0'
                            }
                            {...fileWidth.handleProps}
                        />
                        {(tabsStart !== undefined || tabsEnd !== undefined) && (
                            <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2">
                                <div className="flex items-center">
                                    {tabsStart}
                                </div>
                                <div className="flex items-center gap-1">
                                    {tabsEnd}
                                </div>
                            </div>
                        )}
                        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                            <FolderOpen
                                aria-hidden="true"
                                className="size-9 text-muted-foreground/60"
                            />
                            <p className="text-sm font-medium text-foreground">
                                {t('code_viewer.empty_title')}
                            </p>
                            <p className="max-w-xs text-xs text-muted-foreground">
                                {t('code_viewer.empty_hint')}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={openQuickOpen}
                                >
                                    <Search aria-hidden="true" />
                                    {t('quick_open.find_file')}
                                </Button>
                                {localRoot !== null && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => requestCreate(false)}
                                    >
                                        <FilePlus2 aria-hidden="true" />
                                        {t('common.new_file')}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </section>
                )}
                {treePlacement.placement !== 'left' && treePanel}
            </div>
        </>
    );
}
