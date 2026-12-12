import logo from '@/assets/logo.png';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { ChatStartUsage } from '@/components/shell/chat/chat-start-usage';
import { MessageList } from '@/components/shell/chat/message-list';
import { ProjectRow } from '@/components/shell/chat/project-row';
import { PermissionModeControl } from '@/components/shell/chat/permission-mode-control';
import { Composer } from '@/components/shell/composer';
import type { ContextUsage } from '@/components/shell/context-panel';
import { Button } from '@/components/ui/button';
import { ProjectRootContext } from '@/contexts/project-root-context';
import { markChatActive } from '@/hooks/use-voice-preferences';
import { t } from '@/lib/i18n';
import type { AgentCli, AgentSelection, Subagent } from '@/lib/ide';
import { cn } from '@/lib/utils';
import { Files, Search, Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useChatPanelModel } from './use-chat-panel-model';

export const CHAT_MAX_WIDTH = 560;
export const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
export const SHORTCUT_MODIFIER = IS_MAC ? '⌘' : 'Ctrl';
export const SHORTCUT_SHIFT = IS_MAC ? '⇧' : 'Shift';
export const SHORTCUT_ARIA_MODIFIER = IS_MAC ? 'Meta' : 'Control';
export const SHORTCUT_HINT_CLASS =
    'inline-flex h-5 min-w-5 items-center justify-center rounded border border-border/70 bg-muted/40 px-1 font-mono text-[10px] leading-none text-muted-foreground';

export function ShortcutKeys({ keys }: { keys: string[] }) {
    return (
        <span aria-hidden="true" className="ml-auto inline-flex shrink-0 gap-1">
            {keys.map((key) => (
                <kbd key={key} className={SHORTCUT_HINT_CLASS}>
                    {key}
                </kbd>
            ))}
        </span>
    );
}

export type SharedChatOptions = {
    modes: Record<AgentCli, string>;
    agentTeam: boolean;
    extraRoots: string[];
    worktree: boolean;
};

export const NO_PROJECTS: { root: string; name: string }[] = [];

export const clearNoProject = () => undefined;

export function ChatPanel({
    root,
    fill,
    canCollapse = !fill,
    newChat,
    openConversation,
    onConversation,
    onChanged,
    onSubagents,
    onContext,
    onOpenTerminal,
    onOpenChanges,
    onRunningPrompts,
    collapsed,
    popup,
    onOpenRail,
    onTooNarrow,
    viewSubagent,
    onLeaveSubagent,
    attachFile,
    sendRequest = null,
    selectedFile = null,
    headerStart,
    headerActions,
    headerPortalTarget,
    showHeader = true,
    sharedOptions,
    onSelectionChange,
    projects = NO_PROJECTS,
    acceptsRemote = false,
}: {
    acceptsRemote?: boolean;
    projects?: { root: string; name: string }[];
    root: string;
    fill: boolean;
    canCollapse?: boolean;
    newChat: number;
    openConversation: { id: number; n: number } | null;
    onConversation: (id: number) => void;
    onChanged: () => void;
    onSubagents: (subagents: Subagent[]) => void;
    onContext?: (usage: ContextUsage | null) => void;
    onRunningPrompts?: (prompts: string[]) => void;
    collapsed: boolean;
    popup?: ReactNode;
    onOpenRail?: () => void;
    onTooNarrow: () => void;
    viewSubagent: string | null;
    attachFile: { path: string; n: number } | null;
    sendRequest?: { text: string; n: number } | null;
    selectedFile?: string | null;
    onLeaveSubagent: () => void;
    headerStart?: ReactNode;
    headerActions?: ReactNode;
    headerPortalTarget?: HTMLElement;
    showHeader?: boolean;
    sharedOptions?: SharedChatOptions;
    onSelectionChange?: (selection: AgentSelection) => void;
    onOpenTerminal?: () => void;
    onOpenChanges?: () => void;
}) {
    const {
        text,
        setText,
        focusRequest,
        openChanges,
        cli,
        setWorktree,
        userSelectedWorktree,
        setModes,
        setAgentTeam,
        setExtraRoots,
        mode,
        agentTeam,
        extraRoots,
        worktree,
        selectedModel,
        chatId,
        bottom,
        section,
        width,
        attachmentState,
        attachments,
        attachError,
        turns,
        busy,
        runningSubagentCount,
        lastAnswer,
        freshAnswer,
        choose,
        switchAccount,
        answerPermission,
        stopTurns,
        runCommand,
        addFiles,
        send,
        chooseModel,
        waitingPrompts,
        isNewEmptyChat,
        choicesPopup,
        projectName,
        otherProjects,
        starterPrompts,
    } = useChatPanelModel({
        root,
        fill,
        canCollapse,
        newChat,
        openConversation,
        onConversation,
        onChanged,
        onSubagents,
        onContext,
        onOpenTerminal,
        onOpenChanges,
        onRunningPrompts,
        collapsed,
        popup,
        onOpenRail,
        onTooNarrow,
        viewSubagent,
        onLeaveSubagent,
        attachFile,
        sendRequest,
        selectedFile,
        headerStart,
        headerActions,
        headerPortalTarget,
        showHeader,
        sharedOptions,
        onSelectionChange,
        projects,
        acceptsRemote,
    });

    const composerControls = useMemo(
        () =>
            sharedOptions === undefined ? (
                <ProjectRow
                    busy={busy}
                    projectName={projectName}
                    otherProjects={otherProjects}
                    extraRoots={extraRoots}
                    onExtraRootsChange={setExtraRoots}
                    cli={cli}
                    onModeChange={(next) =>
                        setModes((current) => ({ ...current, [cli]: next }))
                    }
                />
            ) : null,
        [
            busy,
            cli,
            extraRoots,
            otherProjects,
            projectName,
            setExtraRoots,
            setModes,
            sharedOptions,
        ],
    );
    const composerModeControl = useMemo(
        () =>
            sharedOptions === undefined ? (
                <PermissionModeControl
                    busy={busy}
                    cli={cli}
                    mode={mode}
                    onModeChange={(next) =>
                        setModes((current) => ({ ...current, [cli]: next }))
                    }
                    worktree={worktree}
                    onWorktreeChange={(enabled) => {
                        userSelectedWorktree.current = true;
                        setWorktree(enabled);
                    }}
                    agentTeam={agentTeam}
                    onAgentTeamChange={
                        sharedOptions === undefined ? setAgentTeam : undefined
                    }
                />
            ) : null,
        [
            busy,
            cli,
            agentTeam,
            mode,
            setAgentTeam,
            setModes,
            setWorktree,
            sharedOptions,
            userSelectedWorktree,
            worktree,
        ],
    );
    const composer = (
        <Composer
            project={null}
            onClearProject={clearNoProject}
            topControls={composerControls}
            modeControl={composerModeControl}
            focusRequest={focusRequest}
            value={text}
            onChange={setText}
            onSubmit={send}
            busy={busy}
            onStop={stopTurns}
            onCommand={runCommand}
            cli={cli}
            model={selectedModel}
            onChoose={chooseModel}
            onAddFiles={addFiles}
            attachments={attachments}
            attachError={attachError}
            onPasteFiles={attachmentState.pasteFiles}
            onPastePaths={attachmentState.pastePaths}
            onPasteReference={attachmentState.pasteReference}
            onRemoveAttachment={attachmentState.removeAttachment}
            lastAnswer={lastAnswer}
            freshAnswer={freshAnswer}
            popup={popup ?? choicesPopup}
        />
    );

    const chatHeader = showHeader ? (
        <header
            data-testid="chat-panel-header"
            role={headerPortalTarget === undefined ? undefined : 'group'}
            aria-label={
                headerPortalTarget === undefined
                    ? undefined
                    : t('chat_panel.chat_with_ai')
            }
            className={cn(
                'flex h-10 shrink-0 items-center justify-between gap-2 px-2 min-[901px]:h-12',
                headerPortalTarget
                    ? 'h-full w-full border-0 bg-transparent'
                    : 'border-b border-sidebar-border bg-sidebar/50',
            )}
        >
            {headerStart !== undefined && headerStart !== null && (
                <span className="ml-2 flex items-center">{headerStart}</span>
            )}
            <span
                className={cn(
                    'flex shrink-0 items-center gap-0.5',
                    headerPortalTarget && 'min-w-0 flex-1 justify-end',
                )}
            >
                {headerActions}
            </span>
        </header>
    ) : null;

    return (
        <section
            ref={section}
            onFocusCapture={() => markChatActive(chatId)}
            onPointerDownCapture={() => markChatActive(chatId)}
            aria-label={t('chat_panel.chat_with_ai')}
            style={fill ? undefined : { width: width.width }}
            className={cn(
                'relative flex min-h-0 flex-col bg-background',
                collapsed
                    ? 'hidden'
                    : // * display none to flex restarts the animation.
                      'animate-in fade-in-0 slide-in-from-left-6 duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none',
                fill
                    ? 'max-w-full min-w-0 flex-1'
                    : 'max-w-full min-w-0 border-r border-sidebar-border',
            )}
        >
            {!fill && (
                <ResizeHandle
                    label={t('chat_panel.resize_chat_panel')}
                    className="right-0 left-auto translate-x-1/2"
                    {...width.handleProps}
                />
            )}
            {chatHeader !== null &&
                (headerPortalTarget === undefined
                    ? chatHeader
                    : createPortal(chatHeader, headerPortalTarget))}
            <div className="flex min-h-0 flex-1 flex-col bg-background">
                <ProjectRootContext.Provider value={root}>
                    {isNewEmptyChat ? (
                        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-6 sm:px-5">
                            <div className="mx-auto my-auto flex w-full max-w-3xl flex-col items-center justify-center gap-6">
                                <div className="flex w-full min-w-0 flex-col items-center gap-4">
                                    <img
                                        src={logo}
                                        alt=""
                                        className="size-12"
                                    />
                                    <nav
                                        aria-label={t(
                                            'chat_panel.quick_actions',
                                        )}
                                        className="w-full max-w-md"
                                    >
                                        <ul className="space-y-1">
                                            {onOpenTerminal && (
                                                <li>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        aria-keyshortcuts={`${SHORTCUT_ARIA_MODIFIER}+T`}
                                                        onClick={onOpenTerminal}
                                                        className="h-9 w-full justify-start gap-3 px-3 text-muted-foreground"
                                                    >
                                                        <Terminal
                                                            aria-hidden="true"
                                                            className="size-4"
                                                        />
                                                        <span className="min-w-0 flex-1 truncate text-left">
                                                            {t(
                                                                'workspace_pane.mobile_terminal',
                                                            )}
                                                        </span>
                                                        <ShortcutKeys
                                                            keys={[
                                                                SHORTCUT_MODIFIER,
                                                                'T',
                                                            ]}
                                                        />
                                                    </Button>
                                                </li>
                                            )}
                                            {openChanges && (
                                                <li>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        aria-keyshortcuts={`${SHORTCUT_ARIA_MODIFIER}+Shift+G`}
                                                        onClick={openChanges}
                                                        className="h-9 w-full justify-start gap-3 px-3 text-muted-foreground"
                                                    >
                                                        <Files
                                                            aria-hidden="true"
                                                            className="size-4"
                                                        />
                                                        <span className="min-w-0 flex-1 truncate text-left">
                                                            {t(
                                                                'workspace_pane.mobile_changes',
                                                            )}
                                                        </span>
                                                        <ShortcutKeys
                                                            keys={[
                                                                SHORTCUT_MODIFIER,
                                                                SHORTCUT_SHIFT,
                                                                'G',
                                                            ]}
                                                        />
                                                    </Button>
                                                </li>
                                            )}
                                            <li>
                                                <div className="flex h-9 items-center gap-3 rounded-sm px-3 text-sm text-muted-foreground">
                                                    <Search
                                                        aria-hidden="true"
                                                        className="size-4"
                                                    />
                                                    <span className="min-w-0 flex-1 truncate">
                                                        {t(
                                                            'quick_open.find_file',
                                                        )}
                                                    </span>
                                                    <ShortcutKeys
                                                        keys={[
                                                            SHORTCUT_MODIFIER,
                                                            'P',
                                                        ]}
                                                    />
                                                </div>
                                            </li>
                                        </ul>
                                    </nav>
                                </div>
                                {(cli === 'claude' || cli === 'codex') && (
                                    <ChatStartUsage cli={cli} />
                                )}
                                {composer}
                                <div
                                    data-testid="chat-empty-starters"
                                    className="flex w-full flex-col gap-1.5 px-2"
                                >
                                    {starterPrompts.map(
                                        ({ text, icon: Icon }) => (
                                            <Button
                                                key={text}
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setText(text)}
                                                className="min-h-9 w-full justify-start gap-2 whitespace-normal text-left text-xs text-muted-foreground"
                                            >
                                                <Icon
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0"
                                                />
                                                <span>{text}</span>
                                            </Button>
                                        ),
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <MessageList
                            ref={bottom}
                            turns={turns}
                            viewSubagent={viewSubagent}
                            onLeaveSubagent={onLeaveSubagent}
                            onChoose={choose}
                            choicesInPopup
                            onSwitchAccount={switchAccount}
                            onPermission={answerPermission}
                            projectName={projectName}
                            waiting={waitingPrompts}
                            runningSubagentCount={runningSubagentCount}
                        />
                    )}
                </ProjectRootContext.Provider>
            </div>
            {!isNewEmptyChat && (
                <footer className="shrink-0 bg-background pt-3">
                    {composer}
                </footer>
            )}
        </section>
    );
}
