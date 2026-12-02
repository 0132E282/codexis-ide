import { ProjectRootContext } from '@/contexts/project-root-context';
import { ChangesViewerContext } from '@/contexts/changes-viewer-context';
import {
    useCallback,
    useContext,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
    Files,
    FolderOpen,
    ListChecks,
    Search,
    Sparkles,
    Terminal,
} from 'lucide-react';
import logo from '@/assets/logo.png';
import { ChoiceCard } from '@/components/ai-chat/choice-card';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { ProjectRow } from '@/components/shell/chat/project-row';
import { DEFAULT_MODES } from '@/components/shell/chat/cli-options';
import { MessageList } from '@/components/shell/chat/message-list';
import { useAgentTurns } from '@/components/shell/chat/use-agent-turns';
import { formatLines } from '@/components/shell/chat/attachment';
import { useAttachments } from '@/components/shell/chat/use-attachments';
import { useChatSession } from '@/components/shell/chat/use-chat-session';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import { useFreshAnswer } from '@/components/shell/chat/use-fresh-answer';
import { useTooNarrow } from '@/components/shell/chat/use-too-narrow';
import {
    OPEN_USAGE_EVENT,
    type BuiltinCommand,
} from '@/components/shell/chat/builtin-commands';
import type { ContextUsage } from '@/components/shell/context-panel';
import { Composer } from '@/components/shell/composer';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { markChatActive } from '@/hooks/use-voice-preferences';
import { findChoices } from '@/lib/choices-parser';
import { pickFiles } from '@/lib/ide';
import type { AgentCli, AgentSelection, Subagent } from '@/lib/ide';
import { ideSettings, SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';
import { t } from '@/lib/i18n';

// * The chat can be dragged this wide at most, so the file beside it keeps the larger share.
const CHAT_MAX_WIDTH = 560;
const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
const SHORTCUT_MODIFIER = IS_MAC ? '⌘' : 'Ctrl';
const SHORTCUT_SHIFT = IS_MAC ? '⇧' : 'Shift';
const SHORTCUT_ARIA_MODIFIER = IS_MAC ? 'Meta' : 'Control';
const SHORTCUT_HINT_CLASS =
    'inline-flex h-5 min-w-5 items-center justify-center rounded border border-border/70 bg-muted/40 px-1 font-mono text-[10px] leading-none text-muted-foreground';

function ShortcutKeys({ keys }: { keys: string[] }) {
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

/** Settings shared by the chats of the grid: set once in the row under the grid, they replace the ones each chat keeps for itself. */
export type SharedChatOptions = {
    modes: Record<AgentCli, string>;
    agentTeam: boolean;
    extraRoots: string[];
    worktree: boolean;
};

const NO_PROJECTS: { root: string; name: string }[] = [];

// * The chat has no project row above the box.
const clearNoProject = () => undefined;

/** Chat with an AI CLI in the open project: each message is one CLI turn, and the CLI's session id keeps the conversation going. Turns and session ids are saved per workspace, so reopening it continues the same CLI conversation. */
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
    /** The open pane takes the messages the phone app sends; the others ignore them. */
    acceptsRemote?: boolean;
    /** Saved projects (folder + name): the ones other than this chat's can be added to a turn. */
    projects?: { root: string; name: string }[];
    /** Folder of the project this chat belongs to: every command of the panel is addressed to it, so it keeps working while another project is open. */
    root: string;
    fill: boolean;
    /** The chat folds away once squeezed too narrow; by default only when it is not filling (its width is its own). */
    canCollapse?: boolean;
    /** Counter bumped to start a new conversation (ignored while a turn is running). */
    newChat: number;
    /** Conversation picked in the sidebar (ignored while a turn is running). */
    openConversation: { id: number; n: number } | null;
    /** Told which conversation is open, when it is loaded or started. */
    onConversation: (id: number) => void;
    /** Told when a turn was saved, so the list can be read again. */
    onChanged: () => void;
    /** Told which sub-agents the AI has started in the running turn (empty when none). */
    onSubagents: (subagents: Subagent[]) => void;
    /** Told the plan the AI wrote in the open conversation, when it is loaded or a turn writes a new one (null: none). */
    /** Told the context usage of the open conversation whenever it changes (null: none reported yet), for the session rail. */
    onContext?: (usage: ContextUsage | null) => void;
    /** Told the prompts of the turns that are running, whenever that list changes. */
    onRunningPrompts?: (prompts: string[]) => void;
    /** Closed by dragging the editor columns over it: hidden, but still mounted so a running turn goes on. */
    collapsed: boolean;
    /** Laid above the top of the message box (the session rail popup). */
    popup?: ReactNode;
    /** Opens (or closes) the session rail popup: the context ring and `/context` call it. */
    onOpenRail?: () => void;
    /** Told when the editor columns have squeezed the chat narrower than it can be used; the app then closes it. */
    onTooNarrow: () => void;
    /** The sub-agent picked in the sidebar: the chat shows what it is doing instead of the conversation. */
    viewSubagent: string | null;
    /** A file double-clicked in the tree: it joins the attachments of the message. */
    attachFile: { path: string; n: number } | null;
    /** A message a button outside the chat asked it to send (`n` changes on every request). */
    sendRequest?: { text: string; n: number } | null;
    /** The file selected in the file tree (path inside the project): it shows as a chip above the message box and goes with the message. */
    selectedFile?: string | null;
    /** Back from the view of a sub-agent to the conversation. */
    onLeaveSubagent: () => void;
    /** Button at the left end of the bar at the top of the chat (folds the sidebar). */
    headerStart?: ReactNode;
    /** Buttons for the right end of that bar (branch, editor, terminal). */
    headerActions?: ReactNode;
    /** Mounts the active workspace header in the app titlebar instead of above the chat. */
    headerPortalTarget?: HTMLElement;
    /** False in the chat grid, where one bar above all the chats stands in for the bar of each. */
    showHeader?: boolean;
    /** Chat grid: the settings come from the one row under the grid, and the chat shows no row of its own. */
    sharedOptions?: SharedChatOptions;
    /** Reports the selected AI and model to the enclosing workspace. */
    onSelectionChange?: (selection: AgentSelection) => void;
    /** Opens the workspace terminal from the welcome shortcuts. */
    onOpenTerminal?: () => void;
    /** Opens the file viewer's Changes view when the host provides it. */
    onOpenChanges?: () => void;
}) {
    const [text, setText] = useState('');
    const [focusRequest, setFocusRequest] = useState(0);
    const changesViewer = useContext(ChangesViewerContext);
    const openChanges = onOpenChanges ?? changesViewer?.open;
    const [cli, setCli] = useState<AgentCli>('claude');
    const [ownWorktree, setWorktree] = useState(false);
    const defaultCli = useRef<AgentCli>('claude');
    const defaultWorktree = useRef(false);
    const restoredConversationCli = useRef(false);
    const userSelectedCli = useRef(false);
    const restoredConversation = useRef(false);
    const userSelectedWorktree = useRef(false);
    const seenNewChat = useRef(newChat);

    useEffect(() => {
        let isInitialLoad = true;
        const loadDefaultCli = () =>
            void ideSettings
                .get()
                .then((settings) => {
                    defaultCli.current = settings.defaultCli || 'claude';
                    defaultWorktree.current = settings.defaultWorktree;

                    if (
                        isInitialLoad &&
                        !restoredConversationCli.current &&
                        !userSelectedCli.current
                    ) {
                        setCli(defaultCli.current);
                    }

                    isInitialLoad = false;
                })
                .catch(() => {
                    isInitialLoad = false;
                });

        loadDefaultCli();
        window.addEventListener(SETTINGS_SAVED_EVENT, loadDefaultCli);

        return () => {
            isInitialLoad = false;
            window.removeEventListener(SETTINGS_SAVED_EVENT, loadDefaultCli);
        };
    }, []);

    useEffect(() => {
        let isInitialLoad = true;
        const loadDefaultWorktree = () =>
            void ideSettings
                .get()
                .then((settings) => {
                    defaultWorktree.current = settings.defaultWorktree;

                    if (
                        isInitialLoad &&
                        newChat &&
                        openConversation === null &&
                        !restoredConversation.current &&
                        !userSelectedWorktree.current
                    ) {
                        setWorktree(settings.defaultWorktree);
                    }

                    isInitialLoad = false;
                })
                .catch(() => {
                    isInitialLoad = false;
                });

        loadDefaultWorktree();
        window.addEventListener(SETTINGS_SAVED_EVENT, loadDefaultWorktree);

        return () => {
            isInitialLoad = false;
            window.removeEventListener(
                SETTINGS_SAVED_EVENT,
                loadDefaultWorktree,
            );
        };
    }, [newChat, openConversation]);

    useEffect(() => {
        if (newChat === seenNewChat.current) {
            return;
        }

        seenNewChat.current = newChat;
        restoredConversationCli.current = false;
        userSelectedCli.current = false;
        restoredConversation.current = false;
        userSelectedWorktree.current = false;
        setCli(defaultCli.current);
        setWorktree(defaultWorktree.current);
    }, [newChat]);
    // * The model is picked per CLI; none means the CLI's own default.
    const [models, setModels] = useState<Partial<Record<AgentCli, string>>>({});
    const [ownModes, setModes] = useState(DEFAULT_MODES);
    // * Claude only: experimental agent teams.
    const [ownAgentTeam, setAgentTeam] = useState(false);
    // * Worktree: the turns run on their own git branch, in a copy of the project; off by default.
    // * Other projects the AI may also work in; kept for the whole chat, changed between messages.
    const [ownExtraRoots, setExtraRoots] = useState<string[]>([]);
    const modes = sharedOptions?.modes ?? ownModes;
    const mode = modes[cli];
    const agentTeam = sharedOptions?.agentTeam ?? ownAgentTeam;
    const extraRoots = sharedOptions?.extraRoots ?? ownExtraRoots;
    const worktree = sharedOptions?.worktree ?? ownWorktree;
    const selectedModel = models[cli] ?? null;
    const reportSelection = useStableCallback(
        onSelectionChange ?? (() => undefined),
    );

    useEffect(
        () => reportSelection({ cli, model: selectedModel }),
        [cli, selectedModel, reportSelection],
    );
    // * Names this chat among the chats of the grid: only the one in use reads its answers aloud.
    const chatId = useId();
    const bottom = useRef<HTMLDivElement>(null);
    const section = useRef<HTMLElement>(null);
    const width = useResizableWidth(
        'rynox.chat-width',
        384,
        200,
        CHAT_MAX_WIDTH,
        'x',
        'trailing',
    );
    // * The open conversation, so a pasted picture is kept in the database with it.
    const conversationId = useRef<number | undefined>(undefined);
    const getConversationId = useCallback(() => conversationId.current, []);
    const attachmentState = useAttachments(
        root,
        attachFile,
        selectedFile,
        getConversationId,
    );
    const { attachments, attachError } = attachmentState;
    const session = useChatSession({
        root,
        newChat,
        openConversation,
        onConversation: (id) => {
            conversationId.current = id ?? undefined;
            onConversation?.(id);
        },
        onChanged,
        onSubagents,
        onRestoreCli: (restoredCli) => {
            restoredConversationCli.current = true;
            restoredConversation.current = true;
            setCli(restoredCli);
        },
        onReset: attachmentState.reset,
    });
    const { turns, busy, context, subagents } = session;
    const runningSubagentCount = subagents.filter(
        (agent) => !agent.done,
    ).length;
    // * Only a finished answer: the speaker button reads it, and the message box is not redrawn for every streamed piece.
    let lastAnswer = '';

    for (let index = turns.length - 1; index >= 0; index--) {
        if (!turns[index].running && turns[index].answer !== '') {
            lastAnswer = turns[index].answer;

            break;
        }
    }

    const freshAnswer = useFreshAnswer(turns, chatId);
    const reportContext = useStableCallback((usage: ContextUsage | null) =>
        onContext?.(usage),
    );

    useEffect(() => reportContext(context), [context, reportContext]);

    // * Joined text as the key: a streamed piece changes `turns` but not which prompts run, so nothing is reported then.
    const reportRunningPrompts = useStableCallback((prompts: string[]) =>
        onRunningPrompts?.(prompts),
    );
    const runningPromptsKey = JSON.stringify(
        turns.filter((turn) => turn.running).map((turn) => turn.prompt),
    );

    useEffect(
        () => reportRunningPrompts(JSON.parse(runningPromptsKey) as string[]),
        [runningPromptsKey, reportRunningPrompts],
    );

    useTooNarrow(section, canCollapse && !collapsed, onTooNarrow);

    const {
        waiting,
        choose,
        sendFromComposer,
        sendPrompt,
        switchAccount,
        answerPermission,
        stopTurns,
    } = useAgentTurns({
        root,
        projects,
        cli,
        models,
        modes,
        agentTeam,
        extraRoots,
        worktree,
        acceptsRemote,
        session,
        onComposerSent: () => {
            setText('');
            attachmentState.clearAfterSend();
        },
    });

    const runCommand = useStableCallback((command: BuiltinCommand) => {
        switch (command) {
            case 'clear':
                if (session.startNewChat()) {
                    restoredConversationCli.current = false;
                    userSelectedCli.current = false;
                    restoredConversation.current = false;
                    userSelectedWorktree.current = false;
                    setCli(defaultCli.current);
                    setWorktree(defaultWorktree.current);
                }

                break;
            case 'compact':
                // * The Claude CLI compacts the session it resumes; another AI has no such command.
                if (cli === 'claude') {
                    sendPrompt('/compact');
                }

                break;
            case 'stop':
                stopTurns();

                break;
            case 'cost':
                window.dispatchEvent(new Event(OPEN_USAGE_EVENT));

                break;
            case 'context':
                onOpenRail?.();

                break;
        }
    });

    // * The list follows the answer only while the person is at (or near) the bottom: scrolling up to read stays where it is instead of being pulled down on every new word. Sending a message goes back to the bottom.
    const followEnd = useRef(true);
    const turnCount = useRef(0);

    useEffect(() => {
        const list = bottom.current?.closest<HTMLElement>('[data-chat-scroll]');

        if (!list) {
            return;
        }

        const onScroll = () => {
            followEnd.current =
                list.scrollHeight - list.scrollTop - list.clientHeight < 80;
        };

        list.addEventListener('scroll', onScroll, { passive: true });

        return () => list.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        const list = bottom.current?.closest<HTMLElement>('[data-chat-scroll]');
        const added = turns.length > turnCount.current;

        turnCount.current = turns.length;

        if (!list || (!followEnd.current && !added)) {
            return;
        }

        followEnd.current = true;

        // * One scroll per frame, however many words arrived; a new message glides down, the words of an answer follow without delay.
        const frame = requestAnimationFrame(() =>
            list.scrollTo({
                top: list.scrollHeight,
                behavior: added ? 'smooth' : 'auto',
            }),
        );

        return () => cancelAnimationFrame(frame);
    }, [turns]);

    // * A picked file goes into the message as `@path`: both CLIs read the file from that path.
    const addFiles = useCallback(
        () =>
            void pickFiles().then((paths) => {
                if (paths.length === 0) {
                    return;
                }

                setText(
                    (current) =>
                        `${current}${current === '' || current.endsWith('\n') ? '' : '\n'}${paths.map((path) => `@${path}`).join('\n')} `,
                );
            }),
        [],
    );

    // * A message asked for from outside (the plans list) is sent once per request; one that was already there when the chat mounted is not.
    const seenSendRequest = useRef(sendRequest);

    useEffect(() => {
        if (sendRequest !== null && sendRequest !== seenSendRequest.current) {
            seenSendRequest.current = sendRequest;
            sendPrompt(sendRequest.text);
        }
    }, [sendRequest, sendPrompt]);

    // * Stable, so the message box (memoised) does not re-render on every streamed piece of an answer.
    const send = useStableCallback(() => {
        sendFromComposer(
            [
                text.trim(),
                ...attachments.map((attachment) =>
                    attachment.lines === undefined
                        ? `@${attachment.path}`
                        : `${attachment.path}:${formatLines(attachment.lines)}`,
                ),
            ]
                .filter((part) => part !== '')
                .join('\n'),
        );
    });
    const chooseModel = useCallback(
        (chosen: AgentCli, model: string | null) => {
            userSelectedCli.current = true;
            setCli(chosen);
            setModels((all) => ({
                ...all,
                [chosen]: model ?? undefined,
            }));
        },
        [],
    );
    const waitingPrompts = useMemo(
        () => waiting.map((item) => item.prompt),
        [waiting],
    );
    const isNewEmptyChat =
        turns.length === 0 &&
        viewSubagent === null &&
        waitingPrompts.length === 0;

    useEffect(() => {
        if (!acceptsRemote || !isNewEmptyChat) {
            return;
        }

        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.altKey) {
                return;
            }

            const key = event.key.toLowerCase();
            const hasOnlyPrimaryModifier = !event.shiftKey;

            if (key === 't' && hasOnlyPrimaryModifier && onOpenTerminal) {
                event.preventDefault();
                onOpenTerminal();
            } else if (key === 'j' && event.shiftKey) {
                event.preventDefault();
                setFocusRequest((request) => request + 1);
            } else if (key === 'g' && event.shiftKey && openChanges) {
                event.preventDefault();
                openChanges();
            }
        };

        window.addEventListener('keydown', onKeyDown);

        return () => window.removeEventListener('keydown', onKeyDown);
    }, [acceptsRemote, isNewEmptyChat, onOpenTerminal, openChanges]);

    // * The choices the last, finished turn waits for an answer to: a popup above the message box (closed by the card itself), not part of the thread.
    const lastTurn = turns[turns.length - 1];
    const pendingChoices = useMemo(
        () =>
            lastTurn === undefined || lastTurn.running
                ? null
                : findChoices(lastTurn.answer),
        [lastTurn],
    );
    const choicesPopup =
        pendingChoices !== null && viewSubagent === null ? (
            <div className="absolute inset-x-0 bottom-full z-30 mb-2">
                <ChoiceCard
                    key={lastTurn.id}
                    floating
                    choices={pendingChoices}
                    interactive
                    answer={null}
                    onChoose={choose}
                />
            </div>
        ) : null;

    const projectName =
        projects.find((project) => project.root === root)?.name ??
        root.split('/').pop() ??
        root;
    const otherProjects = useMemo(
        () => projects.filter((project) => project.root !== root),
        [projects, root],
    );
    const starterPrompts = [
        {
            text: t('chat_panel.starter_set_up', { project: projectName }),
            icon: FolderOpen,
        },
        {
            text: t('chat_panel.starter_next_steps', { project: projectName }),
            icon: ListChecks,
        },
        {
            text: t('chat_panel.starter_instructions'),
            icon: Sparkles,
        },
    ];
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
                    mode={mode}
                    onModeChange={(next) =>
                        setModes((current) => ({ ...current, [cli]: next }))
                    }
                    agentTeam={agentTeam}
                    onAgentTeamChange={setAgentTeam}
                    worktree={worktree}
                    onWorktreeChange={(enabled) => {
                        userSelectedWorktree.current = true;
                        setWorktree(enabled);
                    }}
                />
            ) : null,
        [
            agentTeam,
            busy,
            cli,
            extraRoots,
            mode,
            otherProjects,
            projectName,
            setExtraRoots,
            setModes,
            sharedOptions,
            worktree,
        ],
    );
    const composer = (
        <Composer
            project={null}
            onClearProject={clearNoProject}
            topControls={composerControls}
            focusRequest={focusRequest}
            value={text}
            onChange={setText}
            onSubmit={send}
            busy={busy}
            onStop={stopTurns}
            onCommand={runCommand}
            cli={cli}
            model={models[cli] ?? null}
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
                    : // * Shown again: it fades in from the side (the section stays mounted, display none to flex restarts the animation).
                      'animate-in fade-in-0 slide-in-from-left-6 duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none',
                // * The chat gives way: when the editor or the file column is dragged out to the full width it shrinks away (and clips) instead of pushing the sidebar off the screen.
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
