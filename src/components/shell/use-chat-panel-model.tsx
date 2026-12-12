import { ChoiceCard } from '@/components/ai-chat/choice-card';

import { formatLines } from '@/components/shell/chat/attachment';

import {
    OPEN_USAGE_EVENT,
    type BuiltinCommand,
} from '@/components/shell/chat/builtin-commands';

import { DEFAULT_MODES } from '@/components/shell/chat/cli-options';

import { useAgentTurns } from '@/components/shell/chat/use-agent-turns';

import { useAttachments } from '@/components/shell/chat/use-attachments';

import { useChatSession } from '@/components/shell/chat/use-chat-session';

import { useFreshAnswer } from '@/components/shell/chat/use-fresh-answer';

import { useStableCallback } from '@/components/shell/chat/use-stable-callback';

import { useTooNarrow } from '@/components/shell/chat/use-too-narrow';

import type { ContextUsage } from '@/components/shell/context-panel';

import { ChangesViewerContext } from '@/contexts/changes-viewer-context';

import { useResizableWidth } from '@/hooks/use-resizable-width';

import { findChoices } from '@/lib/choices-parser';

import { t } from '@/lib/i18n';

import type { AgentCli } from '@/lib/ide';

import { pickFiles } from '@/lib/ide';

import { ideSettings, SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';

import { FolderOpen, ListChecks, Sparkles } from 'lucide-react';

import {
    useCallback,
    useContext,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';

import { CHAT_MAX_WIDTH, NO_PROJECTS, type ChatPanel } from './chat-panel';

export function useChatPanelModel({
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
    onOpenRail,
    onTooNarrow,
    viewSubagent,
    attachFile,
    sendRequest = null,
    selectedFile = null,
    sharedOptions,
    onSelectionChange,
    projects = NO_PROJECTS,
    acceptsRemote = false,
}: Parameters<typeof ChatPanel>[0]) {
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
        resetToDefaults();
    }, [newChat, resetToDefaults]);
    const [models, setModels] = useState<Partial<Record<AgentCli, string>>>({});
    const [ownModes, setModes] = useState(DEFAULT_MODES);
    const [ownAgentTeam, setAgentTeam] = useState(false);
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

    const rememberQuotaFallback = useStableCallback((fallbackCli: AgentCli) => {
        userSelectedCli.current = true;
        setCli(fallbackCli);
    });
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
        onQuotaFallback: rememberQuotaFallback,
        onComposerSent: () => {
            setText('');
            attachmentState.clearAfterSend();
        },
    });

    const runCommand = useStableCallback((command: BuiltinCommand) => {
        switch (command) {
            case 'clear':
                if (session.startNewChat()) {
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

    useEffect(() => {
        const list = bottom.current?.closest<HTMLElement>('[data-chat-scroll]');

        if (!list) {
            return;
        }

        let previousScrollTop = list.scrollTop;
        const onScroll = () => {
            const isNearBottom =
                list.scrollHeight - list.scrollTop - list.clientHeight < 80;

            // * Content may grow before a programmatic scroll event arrives.
            if (list.scrollTop < previousScrollTop || isNearBottom) {
                followEnd.current = isNearBottom;
            }

            previousScrollTop = list.scrollTop;
        };
        let frame: number | null = null;
        const observer = new ResizeObserver(() => {
            if (!followEnd.current || frame !== null) {
                return;
            }

            frame = requestAnimationFrame(() => {
                frame = null;

                if (followEnd.current) {
                    list.scrollTo({ top: list.scrollHeight, behavior: 'auto' });
                    previousScrollTop = list.scrollTop;
                }
            });
        });

        if (list.firstElementChild) {
            observer.observe(list.firstElementChild);
        }

        list.addEventListener('scroll', onScroll, { passive: true });

        return () => {
            list.removeEventListener('scroll', onScroll);
            observer.disconnect();

            if (frame !== null) {
                cancelAnimationFrame(frame);
            }
        };
    }, [turns.length]);

    useEffect(() => {
        const list = bottom.current?.closest<HTMLElement>('[data-chat-scroll]');
        const added = turns.length > turnCount.current;

        turnCount.current = turns.length;

        if (!list || (!followEnd.current && !added)) {
            return;
        }

        followEnd.current = true;

        const frame = requestAnimationFrame(() =>
            list.scrollTo({
                top: list.scrollHeight,
                behavior: added ? 'smooth' : 'auto',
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
            lastTurn === undefined || lastTurn.running
                ? null
                : findChoices(lastTurn.answer),
        [lastTurn],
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
    return {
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
        waiting,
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
        isPlanCli,
        choicesPopup,
        projectName,
        otherProjects,
        starterPrompts,
    };
}
