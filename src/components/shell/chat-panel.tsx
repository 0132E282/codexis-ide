import { ProjectRootContext } from '@/contexts/project-root-context';
import { ChangesViewerContext } from '@/contexts/changes-viewer-context';
import {
    useCallback,
    useContext,
    useEffect,
    useId,
    useLayoutEffect,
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
import { splitPrompt } from '@/components/shell/chat/turn';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { ProjectRow } from '@/components/shell/chat/project-row';
import { MessageList } from '@/components/shell/chat/message-list';
import { SubagentActivityPanel } from '@/components/shell/chat/subagent-activity-panel';
import { useAgentTurns } from '@/components/shell/chat/use-agent-turns';
import { formatLines } from '@/components/shell/chat/attachment';
import { useAttachments } from '@/components/shell/chat/use-attachments';
import { useChatSession } from '@/components/shell/chat/use-chat-session';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import { useFreshAnswer } from '@/components/shell/chat/use-fresh-answer';
import { useTooNarrow } from '@/components/shell/chat/use-too-narrow';
import { ChatStartUsage } from '@/components/shell/chat/chat-start-usage';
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
import { readLimits } from '@/hooks/use-active-limits';
import { findChoices } from '@/lib/choices-parser';
import { pickFiles } from '@/lib/ide';
import { loadChatExtraRoots, saveChatExtraRoots } from '@/lib/chat-extra-roots';
import { saveAgentModes } from '@/lib/agent-modes';
import type {
    AgentCli,
    AgentSelection,
    ClaudeReasoningEffort,
    CodexReasoningEffort,
    Subagent,
} from '@/lib/ide';
import { ideSettings, SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';
import { ideAuth } from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';
import { SESSION_LABEL, WEEK_LABEL } from '@/lib/limit-usage';
import { t } from '@/lib/i18n';
import { getChatSelection, setChatSelection } from '@/lib/workbench-tabs';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { agentModesSet } from '@/store/ui-slice';

const CHAT_MAX_WIDTH = 560;
const conversationScrollPositions = new Map<string, number>();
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

export type SharedChatOptions = {
    modes: Record<AgentCli, string>;
    agentTeam: boolean;
    extraRoots: string[];
    worktree: boolean;
};

const NO_PROJECTS: { root: string; name: string }[] = [];

const clearNoProject = () => undefined;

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
    onReplaceChat,
    onOpenChanges,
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
    onSelectProject,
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
    onSelectProject: (root: string) => void;
    onSelectionChange?: (selection: AgentSelection) => void;
    onOpenTerminal?: () => void;
    onReplaceChat?: () => void;
    onOpenChanges?: () => void;
}) {
    const [text, setText] = useState('');
    const [reply, setReply] = useState<{ key: string; text: string } | null>(
        null,
    );
    const [focusRequest, setFocusRequest] = useState(0);
    const changesViewer = useContext(ChangesViewerContext);
    const openChanges = onOpenChanges ?? changesViewer?.open;
    const selectionKey = `${root}\u0000${openConversation?.id ?? 'current'}\u0000${newChat}`;
    const makeSelection = (key: string) => {
        const saved = getChatSelection(root, openConversation?.id ?? null);
        return {
            key,
            cli: saved?.cli ?? ('claude' as AgentCli),
            models: saved?.model
                ? { [saved.cli]: saved.model }
                : ({} as Partial<Record<AgentCli, string>>),
        };
    };
    const [selectionState, setSelectionState] = useState(() =>
        makeSelection(selectionKey),
    );
    if (selectionState.key !== selectionKey) {
        setSelectionState(makeSelection(selectionKey));
    }
    const { cli, models } = selectionState;
    const setCli = useStableCallback((next: AgentCli) =>
        setSelectionState((current) => ({ ...current, cli: next })),
    );
    const setModels = useStableCallback(
        (
            update: (
                current: Partial<Record<AgentCli, string>>,
            ) => Partial<Record<AgentCli, string>>,
        ) =>
            setSelectionState((current) => ({
                ...current,
                models: update(current.models),
            })),
    );

    const [ownWorktree, setWorktree] = useState(false);
    const defaultCli = useRef<AgentCli>('claude');
    const defaultWorktree = useRef(false);
    const restoredConversationCli = useRef(
        getChatSelection(root, openConversation?.id ?? null) !== undefined,
    );
    const userSelectedCli = useRef(false);
    const restoredConversation = useRef(false);
    const userSelectedWorktree = useRef(false);
    const seenNewChat = useRef(newChat);
    const resetToDefaults = useStableCallback(() => {
        restoredConversationCli.current = false;
        userSelectedCli.current = false;
        restoredConversation.current = false;
        userSelectedWorktree.current = false;
        setCli(defaultCli.current);
        setWorktree(defaultWorktree.current);
    });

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
    }, [setCli]);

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
        resetToDefaults();
    }, [newChat, resetToDefaults]);

    const dispatch = useAppDispatch();
    const savedModes = useAppSelector((state) => state.ui.agentModes);
    const setAgentMode = useStableCallback(
        (selectedCli: AgentCli, nextMode: string) => {
            const nextModes = { ...savedModes, [selectedCli]: nextMode };
            saveAgentModes(nextModes);
            dispatch(agentModesSet(nextModes));
        },
    );
    const [ownAgentTeam, setAgentTeam] = useState(false);
    const [codexReasoningEffort, setCodexReasoningEffort] =
        useState<CodexReasoningEffort>('medium');
    const [claudeReasoningEffort, setClaudeReasoningEffort] =
        useState<ClaudeReasoningEffort>('medium');
    const [ownExtraRoots, setOwnExtraRoots] = useState<string[]>([]);
    const ownExtraRootsRef = useRef<string[]>([]);
    const rootsConversation = useRef<number | undefined>(undefined);
    const setExtraRoots = useStableCallback((next: string[]) => {
        ownExtraRootsRef.current = next;
        setOwnExtraRoots(next);

        if (rootsConversation.current !== undefined) {
            saveChatExtraRoots(root, rootsConversation.current, next);
        }
    });
    const modes = sharedOptions?.modes ?? savedModes;
    const mode = modes[cli];
    const agentTeam = sharedOptions?.agentTeam ?? ownAgentTeam;
    const extraRoots = sharedOptions?.extraRoots ?? ownExtraRoots;
    const worktree = sharedOptions?.worktree ?? ownWorktree;
    const selectedModel = models[cli] ?? null;
    const reportSelection = useStableCallback(
        onSelectionChange ?? (() => undefined),
    );

    useEffect(() => {
        if (selectionState.key === selectionKey)
            reportSelection({ cli, model: selectedModel });
    }, [cli, selectedModel, reportSelection, selectionState.key, selectionKey]);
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
    const conversationId = useRef<number | undefined>(openConversation?.id);
    const pendingSelection = useRef<AgentSelection | null>(null);
    const identityNewChat = useRef(newChat);
    useLayoutEffect(() => {
        pendingSelection.current = null;
        const isNewChat = identityNewChat.current !== newChat;
        identityNewChat.current = newChat;
        conversationId.current = isNewChat ? undefined : openConversation?.id;
    }, [selectionKey, openConversation?.id, newChat]);
    const attachmentState = useAttachments(root, attachFile, selectedFile);
    const { attachments, attachError } = attachmentState;
    const session = useChatSession({
        root,
        newChat,
        openConversation,
        onConversation: (id) => {
            conversationId.current = id ?? undefined;
            if (id !== null && pendingSelection.current !== null) {
                const pending = pendingSelection.current;
                pendingSelection.current = null;
                setChatSelection(root, id, pending.cli, pending.model);
                restoredConversationCli.current = true;
                setCli(pending.cli);
                setModels(() =>
                    pending.model ? { [pending.cli]: pending.model } : {},
                );
            } else if (openConversation === null && id !== null) {
                const saved = getChatSelection(root, id);
                if (saved) {
                    restoredConversationCli.current = true;
                    setCli(saved.cli);
                    setModels(() =>
                        saved.model ? { [saved.cli]: saved.model } : {},
                    );
                }
            }
            rootsConversation.current = id ?? undefined;

            if (id === null) {
                setExtraRoots([]);
            } else {
                const saved = loadChatExtraRoots(root, id);

                if (saved !== null) {
                    setExtraRoots(saved);
                } else {
                    saveChatExtraRoots(root, id, ownExtraRootsRef.current);
                }
            }

            onConversation?.(id);
        },
        onChanged,
        onSubagents,
        onRestoreCli: (restoredCli) => {
            restoredConversationCli.current = true;
            restoredConversation.current = true;
            if (!getChatSelection(root, openConversation?.id ?? null))
                setCli(restoredCli);
        },
        onReset: attachmentState.reset,
    });
    const { turns, busy, context, subagents } = session;
    const loadedWorkspace = session.workspace.current;
    const loadedConversation = session.conversation.current;
    useEffect(() => {
        if (
            openConversation !== null ||
            turns.length > 0 ||
            busy ||
            loadedWorkspace === null ||
            loadedConversation === null ||
            getChatSelection(root, loadedConversation) !== undefined
        )
            return;
        let active = true;
        const chooseAvailable = async () => {
            const settings = await ideSettings.get();
            const current = settings.defaultCli || 'claude';
            if (current !== 'claude' && current !== 'codex') return;
            const alternative = current === 'claude' ? 'codex' : 'claude';
            const [profiles, statuses] = await Promise.all([
                ideProfiles.list(),
                ideAuth.status(),
            ]);
            const status = statuses.find(
                (entry) => entry.provider === alternative,
            );
            if (!status?.installed || !status.loggedIn) return;
            const profileId = (provider: 'claude' | 'codex') =>
                profiles.find(
                    (profile) => profile.cli === provider && profile.active,
                )?.id ?? 0;
            const [currentLimits, alternativeLimits] = await Promise.all([
                readLimits(current, profileId(current)),
                readLimits(alternative, profileId(alternative)),
            ]);
            const findLimit = (limits: typeof currentLimits, label: string) =>
                limits?.find((limit) => limit.label === label)?.percent;
            const currentSession = findLimit(currentLimits, SESSION_LABEL);
            const currentWeek = findLimit(currentLimits, WEEK_LABEL);
            const alternativeSession = findLimit(
                alternativeLimits,
                SESSION_LABEL,
            );
            const alternativeWeek = findLimit(alternativeLimits, WEEK_LABEL);
            if (
                active &&
                !userSelectedCli.current &&
                !restoredConversationCli.current &&
                (currentSession === 100 || currentWeek === 100) &&
                alternativeSession !== undefined &&
                alternativeSession >= 0 &&
                alternativeSession < 100 &&
                alternativeWeek !== undefined &&
                alternativeWeek >= 0 &&
                alternativeWeek < 100
            ) {
                setSelectionState((selection) =>
                    selection.key === selectionKey && selection.cli === current
                        ? { ...selection, cli: alternative }
                        : selection,
                );
            }
        };
        void chooseAvailable().catch(() => undefined);
        return () => {
            active = false;
        };
    }, [
        openConversation,
        selectionKey,
        turns.length,
        busy,
        root,
        loadedWorkspace,
        loadedConversation,
    ]);
    const runningSubagentCount = subagents.filter(
        (agent) => !agent.done,
    ).length;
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
        codexReasoningEffort,
        claudeReasoningEffort,
        extraRoots,
        worktree,
        acceptsRemote,
        session,
        onComposerSent: () => {
            setText('');
            setReply(null);
            attachmentState.clearAfterSend();
        },
    });

    const runCommand = useStableCallback((command: BuiltinCommand) => {
        switch (command) {
            case 'clear':
                if (onReplaceChat !== undefined) {
                    onReplaceChat();
                    resetToDefaults();
                } else if (session.startNewChat()) {
                    resetToDefaults();
                }

                break;
            case 'compact':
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

    const followEnd = useRef(true);
    const turnCount = useRef(0);
    const scrollKey = `${root}\u0000${openConversation?.id ?? session.conversation.current ?? 'current'}`;
    const hasMessages = turns.length > 0;

    useLayoutEffect(() => {
        const list = bottom.current?.closest<HTMLElement>('[data-chat-scroll]');

        if (!list) {
            return;
        }

        const saved = conversationScrollPositions.get(scrollKey);
        if (saved !== undefined) {
            list.scrollTop = saved;
            followEnd.current = false;
            turnCount.current = turns.length;
        } else {
            followEnd.current = true;
            turnCount.current = 0;
        }

        const onScroll = () => {
            conversationScrollPositions.set(scrollKey, list.scrollTop);
            followEnd.current =
                list.scrollHeight - list.scrollTop - list.clientHeight < 80;
        };

        list.addEventListener('scroll', onScroll, { passive: true });

        return () => list.removeEventListener('scroll', onScroll);
        // * Reattach only for a different conversation or when its message list appears.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scrollKey, hasMessages]);

    useEffect(() => {
        const list = bottom.current?.closest<HTMLElement>('[data-chat-scroll]');
        const added = turns.length > turnCount.current;
        const hadTurns = turnCount.current > 0;

        turnCount.current = turns.length;

        if (!list || (!followEnd.current && !added)) {
            return;
        }

        followEnd.current = true;

        const frame = requestAnimationFrame(() =>
            list.scrollTo({
                top: list.scrollHeight,
                behavior: added && hadTurns ? 'smooth' : 'auto',
            }),
        );

        return () => cancelAnimationFrame(frame);
    }, [turns]);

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

    const seenSendRequest = useRef(sendRequest);

    useEffect(() => {
        if (sendRequest !== null && sendRequest !== seenSendRequest.current) {
            seenSendRequest.current = sendRequest;
            sendPrompt(sendRequest.text);
        }
    }, [sendRequest, sendPrompt]);

    // * Stable so the memoised composer skips re-rendering on every streamed piece.
    const send = useStableCallback(() => {
        sendFromComposer(
            [
                text.trim(),
                ...attachments.map((attachment) =>
                    attachment.lines === undefined
                        ? /\.(png|jpe?g|gif|webp)$/i.test(attachment.path)
                            ? `![${attachment.name.replace(/[[\]\\]/g, '\\$&')}](${encodeURI(attachment.path).replace(/[()]/g, (character) => (character === '(' ? '%28' : '%29'))})`
                            : `@${attachment.path}`
                        : `${attachment.path}:${formatLines(attachment.lines)}`,
                ),
            ]
                .filter((part) => part !== '')
                .join('\n'),
            reply?.key === selectionKey ? reply.text : undefined,
        );
    });
    const chooseModel = useCallback(
        (chosen: AgentCli, model: string | null) => {
            userSelectedCli.current = true;
            setCli(chosen);
            if (conversationId.current === undefined) {
                pendingSelection.current = { cli: chosen, model };
            }
            setChatSelection(
                root,
                conversationId.current ?? null,
                chosen,
                model,
            );
            setModels((all) => ({
                ...all,
                [chosen]: model ?? undefined,
            }));
        },
        [root, setCli, setModels],
    );
    const waitingPrompts = useMemo(
        () => waiting.map((item) => item.prompt),
        [waiting],
    );
    const isNewEmptyChat =
        turns.length === 0 &&
        viewSubagent === null &&
        waitingPrompts.length === 0;
    const isPlanCli = cli === 'claude' || cli === 'codex';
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

    const lastTurn = turns[turns.length - 1];
    const pendingChoices = useMemo(
        () =>
            lastTurn === undefined ||
            lastTurn.running ||
            waitingPrompts.length > 0
                ? null
                : findChoices(lastTurn.answer),
        [lastTurn, waitingPrompts],
    );
    const lastTurnId = lastTurn?.id;
    const choicesPopup = useMemo(
        () =>
            pendingChoices !== null && viewSubagent === null ? (
                <div className="absolute inset-x-0 bottom-full z-30 mb-2 animate-in duration-150 ease-out fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none">
                    <ChoiceCard
                        key={lastTurnId}
                        floating
                        choices={pendingChoices}
                        interactive
                        answer={null}
                        onChoose={choose}
                    />
                </div>
            ) : null,
        [pendingChoices, viewSubagent, lastTurnId, choose],
    );

    const waitingPopup = useMemo(
        () =>
            waitingPrompts.length > 0 && viewSubagent === null ? (
                <div className="absolute inset-x-0 bottom-full z-30 mb-2 animate-in duration-150 ease-out fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none">
                    <div
                        role="status"
                        className="max-h-[32vh] overflow-y-auto rounded-2xl border border-border/70 bg-popover/95 px-3 py-2.5 shadow-lg backdrop-blur-sm"
                    >
                        <p className="px-1 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
                            {t('chat_panel.waiting_title', {
                                count: waitingPrompts.length,
                            })}
                        </p>
                        <ol className="space-y-0.5">
                            {waitingPrompts.map((prompt, index) => {
                                const { text, files } = splitPrompt(prompt);

                                return (
                                    <li
                                        key={`${index}-${prompt}`}
                                        className="flex items-start gap-2.5 rounded-lg px-1 py-1.5 text-sm transition-colors hover:bg-muted/50"
                                    >
                                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground">
                                            {index + 1}
                                        </span>
                                        <span className="line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                                            {text !== ''
                                                ? text
                                                : files
                                                      .map((file) => file.name)
                                                      .join(', ')}
                                        </span>
                                    </li>
                                );
                            })}
                        </ol>
                    </div>
                </div>
            ) : null,
        [waitingPrompts, viewSubagent],
    );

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
                    display="projects"
                    busy={busy}
                    projectName={projectName}
                    otherProjects={otherProjects}
                    extraRoots={extraRoots}
                    onExtraRootsChange={setExtraRoots}
                    onSelectProject={onSelectProject}
                    cli={cli}
                    mode={mode}
                    onModeChange={(next) => setAgentMode(cli, next)}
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
            onSelectProject,
            projectName,
            setExtraRoots,
            setAgentMode,
            sharedOptions,
            worktree,
        ],
    );
    const composerSettings = useMemo(
        () =>
            sharedOptions === undefined ? (
                <ProjectRow
                    display="settings"
                    busy={busy}
                    projectName={projectName}
                    otherProjects={otherProjects}
                    extraRoots={extraRoots}
                    onExtraRootsChange={setExtraRoots}
                    onSelectProject={onSelectProject}
                    cli={cli}
                    mode={mode}
                    onModeChange={(next) => setAgentMode(cli, next)}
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
            onSelectProject,
            projectName,
            setExtraRoots,
            setAgentMode,
            sharedOptions,
            worktree,
        ],
    );
    const composer = (
        <>
            {reply?.key === selectionKey && (
                <div className="mx-4 flex items-center gap-2 rounded border px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                        Trả lời: {reply.text}
                    </span>
                    <button
                        type="button"
                        aria-label="Hủy trả lời"
                        onClick={() => setReply(null)}
                    >
                        ×
                    </button>
                </div>
            )}
            <Composer
                project={null}
                onClearProject={clearNoProject}
                topControls={composerControls}
                toolbarControls={composerSettings}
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
                codexReasoningEffort={codexReasoningEffort}
                onCodexReasoningEffortChange={setCodexReasoningEffort}
                claudeReasoningEffort={claudeReasoningEffort}
                onClaudeReasoningEffortChange={setClaudeReasoningEffort}
                onAddFiles={addFiles}
                attachments={attachments}
                attachError={attachError}
                onPasteFiles={attachmentState.pasteFiles}
                onPastePaths={attachmentState.pastePaths}
                onPasteReference={attachmentState.pasteReference}
                onRemoveAttachment={attachmentState.removeAttachment}
                lastAnswer={lastAnswer}
                freshAnswer={freshAnswer}
                popup={popup ?? choicesPopup ?? waitingPopup}
            />
        </>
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
            onKeyDown={(event) => {
                if (
                    !event.defaultPrevented &&
                    busy &&
                    event.ctrlKey &&
                    !event.metaKey &&
                    !event.altKey &&
                    !event.shiftKey &&
                    event.key.toLowerCase() === 'c' &&
                    !window.getSelection()?.toString()
                ) {
                    const target = event.target;
                    if (
                        target instanceof HTMLInputElement ||
                        target instanceof HTMLTextAreaElement
                    ) {
                        if (target.selectionStart !== target.selectionEnd)
                            return;
                    }
                    event.preventDefault();
                    stopTurns();
                }
            }}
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
            <div className="relative flex min-h-0 flex-1 flex-col bg-background">
                <ProjectRootContext.Provider value={root}>
                    <SubagentActivityPanel
                        subagents={subagents}
                        turns={turns}
                    />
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
                                {isPlanCli && <ChatStartUsage cli={cli} />}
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
                            onReply={(replyText) => {
                                setReply({
                                    key: selectionKey,
                                    text: replyText,
                                });
                                setFocusRequest((current) => current + 1);
                            }}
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
