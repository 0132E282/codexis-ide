import type { InlineAnswer } from '@/components/ai-chat/inline-ask';
import { CodeViewer } from '@/components/code-viewer';
import { ChatHeaderActions } from '@/components/shell/chat-header-actions';
import { ChatPanel } from '@/components/shell/chat-panel';
import { DockLayout } from '@/components/shell/dock-layout';
import { Button } from '@/components/ui/button';
import { ChangesViewerContext } from '@/contexts/changes-viewer-context';
import type { Pane, PaneState } from '@/hooks/use-pane-state';
import { api } from '@/lib/api';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
    Files,
    GitCompareArrows,
    MessageSquare,
    Terminal,
    type LucideIcon,
} from 'lucide-react';
import { useWorkspacePaneModel } from './use-workspace-pane-model';

export type MobileWorkspaceTab = 'chat' | 'files' | 'changes' | 'terminal';

export const askAssistant =
    (root: string) =>
    async (
        reference: {
            path: string;
            startLine: number;
            endLine: number;
            text: string;
        },
        question: string,
    ) =>
        (
            await api.post<InlineAnswer>('/ai-chat/inline-ask', {
                root,
                ...reference,
                question,
            })
        ).data;

export const noViewerChange = () => undefined;
export const NO_CHANGES: never[] = [];

export const MOBILE_TABS: {
    id: MobileWorkspaceTab;
    icon: LucideIcon;
    labelKey: string;
}[] = [
    { id: 'chat', icon: MessageSquare, labelKey: 'workspace_pane.mobile_chat' },
    { id: 'files', icon: Files, labelKey: 'workspace_pane.mobile_files' },
    {
        id: 'changes',
        icon: GitCompareArrows,
        labelKey: 'workspace_pane.mobile_changes',
    },
    {
        id: 'terminal',
        icon: Terminal,
        labelKey: 'workspace_pane.mobile_terminal',
    },
];

export const shortPath = (path: string) => {
    const folders = path.split(/[\\/]/).filter(Boolean);

    return folders.length <= 2 ? path : `…/${folders.slice(-2).join('/')}`;
};

export const REOPENED_CHATS = new Set<string>();

export function WorkspacePane({
    pane,
    state,
    active,
    titlebarTarget,
    projects,
    codeDetached,
    onFocusCodeWindow,
    onNewTerminal,
    onShowTerminal,
    onOpenSettings,
    onOpenInVscode,
    onPatch,
    onShowHistory,
    onRefreshConversations,
    pinnedConversationIds,
    onTogglePinConversation,
}: {
    pane: Pane;
    state: PaneState;
    active: boolean;
    titlebarTarget?: HTMLElement;
    projects: { root: string; name: string }[];
    phoneOpen: boolean;
    codeDetached: boolean;
    onFocusCodeWindow: () => void;
    onNewTerminal: () => void;
    onShowTerminal: () => void;
    onOpenSettings: () => void;
    onOpenPhone: () => void;
    onOpenInVscode: () => void;
    onPatch: (key: string, change: Partial<PaneState>) => void;
    onShowHistory: (path?: string) => void;
    onRefreshConversations: (root: string) => void;
    pinnedConversationIds: number[];
    onTogglePinConversation: (id: number) => void;
}) {
    const {
        mobileTab,
        isNarrowViewport,
        workspaceLayoutRef,
        workspaceWidth,
        aiSelection,
        setAiSelection,
        railOpen,
        treePlacement,
        railContext,
        setRailContext,
        setRailRefresh,
        openRequest,
        changesRequest,
        filesHidden,
        treeClosed,
        setTreeClosed,
        changesViewer,
        sendReviewNote,
        selectMobileTab,
        reportFiles,
        reportChanges,
        restoreTabs,
        toggleRail,
        isChatCollapsed,
        railPopup,
        dockPanels,
        treeToolbarInfo,
    } = useWorkspacePaneModel({
        pane,
        state,
        active,
        titlebarTarget,
        projects,
        codeDetached,
        onFocusCodeWindow,
        onNewTerminal,
        onShowTerminal,
        onOpenSettings,
        onOpenInVscode,
        onPatch,
        onShowHistory,
        onRefreshConversations,
        pinnedConversationIds,
        onTogglePinConversation,
    });

    return (
        <div
            ref={workspaceLayoutRef}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        >
            <nav
                aria-label={t('workspace_pane.mobile_navigation')}
                className="flex shrink-0 gap-1 overflow-x-auto border-b border-sidebar-border bg-sidebar/70 p-1 min-[601px]:h-9 min-[901px]:hidden"
            >
                {MOBILE_TABS.map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        aria-pressed={mobileTab === tab.id}
                        onClick={() => selectMobileTab(tab.id)}
                        className={cn(
                            'flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[601px]:min-h-7',
                            mobileTab === tab.id &&
                                'bg-accent text-accent-foreground',
                        )}
                    >
                        <tab.icon
                            aria-hidden="true"
                            className="size-4 shrink-0"
                        />
                        <span className="truncate">{t(tab.labelKey)}</span>
                    </button>
                ))}
            </nav>
            <DockLayout
                panels={dockPanels}
                trailingGrows={
                    state.editorVisible && state.chatCollapsed && !filesHidden
                }
                trailingHidden={
                    filesHidden || (isNarrowViewport && mobileTab === 'chat')
                }
                trailingEmpty={!state.editorVisible && treeClosed}
                trailingFirst={treePlacement.placement === 'left'}
                trailing={
                    <div
                        className={cn(
                            'flex min-h-0 min-w-0 flex-1 ring-1 ring-inset ring-border',
                            isNarrowViewport &&
                                mobileTab === 'terminal' &&
                                'hidden',
                        )}
                    >
                        <CodeViewer
                            alwaysShowEditor
                            widthBudget={workspaceWidth || undefined}
                            treeClosed={treeClosed}
                            onTreeClosedChange={setTreeClosed}
                            chatCollapsed={state.chatCollapsed}
                            active={active}
                            treePlacement={treePlacement}
                            hasWindowButtons={false}
                            treeToolbarInfo={treeToolbarInfo}
                            tabsEnd={
                                state.chatCollapsed ? (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={t(
                                            'workspace_pane.open_chat_panel',
                                        )}
                                        title={t(
                                            'workspace_pane.open_chat_panel',
                                        )}
                                        onClick={() =>
                                            onPatch(pane.key, {
                                                chatCollapsed: false,
                                            })
                                        }
                                        className="text-muted-foreground"
                                    >
                                        <MessageSquare
                                            aria-hidden="true"
                                            className="size-5"
                                        />
                                    </Button>
                                ) : undefined
                            }
                            onAttachFile={(path) =>
                                onPatch(pane.key, {
                                    attachFile: {
                                        path,
                                        n: (state.attachFile?.n ?? 0) + 1,
                                    },
                                })
                            }
                            openRequest={openRequest}
                            changesRequest={changesRequest}
                            repo={`local:${pane.root}`}
                            repos={[`local:${pane.root}`]}
                            onViewRepo={noViewerChange}
                            changes={NO_CHANGES}
                            assistant={{ name: 'Codexis' }}
                            aiSelection={aiSelection}
                            onInlineAsk={askAssistant(pane.root)}
                            onShowHistory={onShowHistory}
                            onSendReviewNote={sendReviewNote}
                            onActiveFile={(file) =>
                                onPatch(pane.key, { activeFile: file })
                            }
                            onFilesReport={reportFiles}
                            onGitChanges={reportChanges}
                            closeRequest={state.closeFile}
                            pinRequest={state.pinFile}
                            revealRequest={state.revealFolder}
                            restoreTabs={restoreTabs}
                            onEditorVisible={(visible) =>
                                onPatch(pane.key, {
                                    editorVisible: visible,
                                    ...(visible &&
                                    state.chatCollapsed &&
                                    !isChatCollapsed
                                        ? { chatCollapsed: false }
                                        : {}),
                                })
                            }
                        />
                    </div>
                }
            >
                <div
                    className={cn(
                        'flex min-h-0 min-w-0 flex-1 ring-1 ring-inset ring-border',
                        isNarrowViewport && mobileTab !== 'chat' && 'hidden',
                    )}
                >
                    <ChangesViewerContext.Provider value={changesViewer}>
                        <ChatPanel
                            root={pane.root}
                            onOpenTerminal={onNewTerminal}
                            headerPortalTarget={
                                active ? titlebarTarget : undefined
                            }
                            acceptsRemote={active}
                            projects={projects}
                            onSelectionChange={setAiSelection}
                            fill
                            headerActions={
                                <ChatHeaderActions
                                    onOpenInVscode={onOpenInVscode}
                                    conversationId={state.conversation}
                                    isConversationPinned={
                                        state.conversation !== null &&
                                        pinnedConversationIds.includes(
                                            state.conversation,
                                        )
                                    }
                                    onToggleConversationPin={() => {
                                        if (state.conversation !== null) {
                                            onTogglePinConversation(
                                                state.conversation,
                                            );
                                        }
                                    }}
                                    railOpen={railOpen}
                                    onToggleRail={toggleRail}
                                    contextUsage={railContext}
                                />
                            }
                            canCollapse={!filesHidden}
                            onTooNarrow={() =>
                                onPatch(pane.key, { chatCollapsed: true })
                            }
                            attachFile={state.attachFile}
                            sendRequest={state.sendPrompt}
                            selectedFile={state.activeFile}
                            viewSubagent={state.viewSubagent}
                            onLeaveSubagent={() =>
                                onPatch(pane.key, { viewSubagent: null })
                            }
                            popup={railPopup}
                            onOpenRail={toggleRail}
                            collapsed={isChatCollapsed}
                            newChat={state.newChat}
                            openConversation={state.picked}
                            onConversation={(id) => {
                                onPatch(pane.key, { conversation: id });
                                onRefreshConversations(pane.root);
                            }}
                            onChanged={() => {
                                onRefreshConversations(pane.root);
                                setRailRefresh((count) => count + 1);
                            }}
                            onContext={setRailContext}
                            onRunningPrompts={(runningPrompts) =>
                                onPatch(pane.key, { runningPrompts })
                            }
                            onSubagents={(subagents) =>
                                onPatch(pane.key, { subagents })
                            }
                        />
                    </ChangesViewerContext.Provider>
                </div>
            </DockLayout>
        </div>
    );
}
