import {
    Asterisk,
    Bot,
    ChevronRight,
    FilePlus2,
    FilePenLine,
    FileText,
    FolderOpen,
    FolderSearch,
    Globe,
    ListTodo,
    MessageCircleQuestion,
    MessageSquare,
    NotebookPen,
    Search,
    Terminal,
    User,
    Wrench,
} from 'lucide-react';
import {
    ElapsedTime,
    StatusDot,
} from '@/components/shell/chat/subagent-status';
import { UserMessage } from '@/components/shell/chat/user-message';
import type { LucideIcon } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ChoiceHandlers } from '@/components/ai-chat/choice-card';
import { ChatImage } from '@/components/ai-chat/chat-image';
import { MarkdownContent } from '@/components/ai-chat/markdown-content';
import { ChangedFilesCard } from '@/components/shell/changed-files-card';
import { UnifiedDiff } from '@/components/ai-chat/unified-diff';
import { CLI_ICONS, CLIS } from '@/components/shell/chat/cli-options';
import type { AgentCli, ChangedFile, Step } from '@/lib/ide';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';
import { useTypewriter } from '@/hooks/use-typewriter';

function StepText({
    text,
    streaming,
    choices,
}: {
    text: string;
    streaming: boolean;
    choices: ChoiceHandlers;
}) {
    const displayed = useTypewriter(text, streaming);
    return <MarkdownContent content={displayed} choices={choices} />;
}

type ToolStep = Extract<Step, { kind: 'tool' }>;

const TOOL_STATUS_ICON_CLASS = {
    running: 'animate-pulse text-amber-400 motion-reduce:animate-none',
    ok: 'text-emerald-500',
    error: 'text-[#d9573f]',
} as const;

const TOOL_ICONS: Record<string, LucideIcon> = {
    bash: Terminal,
    terminal: Terminal,
    shell: Terminal,
    exec: Terminal,
    exec_command: Terminal,
    read: FileText,
    read_file: FileText,
    write: FilePlus2,
    write_file: FilePlus2,
    edit: FilePenLine,
    edit_file: FilePenLine,
    multiedit: FilePenLine,
    apply_patch: FilePenLine,
    glob: FolderSearch,
    find_files: FolderSearch,
    grep: Search,
    search: Search,
    search_files: Search,
    ls: FolderOpen,
    list_dir: FolderOpen,
    websearch: Globe,
    web_search: Globe,
    webfetch: Globe,
    web_fetch: Globe,
    task: Bot,
    agent: Bot,
    todowrite: ListTodo,
    askuserquestion: MessageCircleQuestion,
    notebookedit: NotebookPen,
};

const FILE_TOOL_NAMES = new Set(['read', 'write', 'edit', 'multiedit']);

const SHELL_TOKEN = /("[^"]*"|'[^']*'|\s+|&&|\|\||[|;<>&]+|[^\s|;<>&"']+)/g;

function ShellCommand({ command }: { command: string }) {
    let expectProgram = true;

    return command.split(SHELL_TOKEN).map((token, index): ReactNode => {
        if (token === '' || /^\s+$/.test(token)) {
            return token;
        }

        if (/^(&&|\|\||[|;<>&]+)$/.test(token)) {
            expectProgram = !/^[<>]+$/.test(token);

            return (
                <span key={index} className="text-muted-foreground">
                    {token}
                </span>
            );
        }

        const color = expectProgram
            ? 'font-semibold text-sky-400'
            : /^["']/.test(token)
              ? 'text-emerald-400'
              : token.startsWith('-')
                ? 'text-amber-400'
                : '';

        expectProgram = false;

        return (
            <span key={index} className={color}>
                {token}
            </span>
        );
    });
}

function ToolRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 max-w-full gap-3 px-3 py-1.5 [&:not(:first-child)]:border-t">
            <span className="w-8 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">
                {label}
            </span>
            <pre className="max-h-64 min-w-0 max-w-full flex-1 overflow-x-auto overflow-y-auto font-mono text-xs/5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {children}
            </pre>
        </div>
    );
}

const ToolView = memo(function ToolView({ step }: { step: ToolStep }) {
    const [toggled, setToggled] = useState<boolean | null>(null);
    const open = toggled ?? step.status === 'error';
    const summary = step.description || step.input;
    const hasDetail =
        step.change !== undefined ||
        step.input !== '' ||
        (step.output !== null && step.output !== '');

    return (
        <div className="min-w-0">
            <button
                type="button"
                aria-expanded={open}
                disabled={!hasDetail}
                onClick={() => setToggled(!open)}
                className="flex w-full min-w-0 items-baseline gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
                <span className="shrink-0 font-semibold">{step.name}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {summary}
                </span>
                <ChevronRight
                    aria-hidden="true"
                    className={cn(
                        'ml-auto size-3.5 shrink-0 translate-y-0.5 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none',
                        open && 'rotate-90',
                        !hasDetail && 'invisible',
                    )}
                />
            </button>
            {step.images?.map((source, index) => (
                <ChatImage key={index} src={source} alt={step.name} />
            ))}
            {open && hasDetail && (
                <div className="mt-2 min-w-0 max-w-full animate-in overflow-hidden rounded-lg border bg-card duration-150 ease-out fade-in slide-in-from-top-1 motion-reduce:animate-none">
                    {step.change !== undefined ? (
                        <div className="max-h-72 overflow-auto">
                            {step.input !== '' && (
                                <p className="border-b px-3 py-1.5 font-mono text-xs text-muted-foreground">
                                    {step.input}
                                </p>
                            )}
                            <UnifiedDiff
                                before={step.change.before}
                                after={step.change.after}
                            />
                        </div>
                    ) : (
                        step.input !== '' && (
                            <ToolRow label="IN">
                                {step.name === 'Bash' ? (
                                    <ShellCommand command={step.input} />
                                ) : (
                                    step.input
                                )}
                            </ToolRow>
                        )
                    )}
                    {step.output !== null && step.output !== '' && (
                        <ToolRow label="OUT">{step.output}</ToolRow>
                    )}
                </div>
            )}
        </div>
    );
});

function SpeakerLabel({ cli }: { cli: AgentCli }) {
    const Icon = CLI_ICONS[cli];

    return (
        <p className="flex items-center gap-2 font-semibold">
            <Icon aria-hidden="true" className="size-4" />
            {CLIS.find((item) => item.value === cli)?.label ?? cli}
        </p>
    );
}

function SubagentCard({
    step,
    agent,
    steps,
    choices,
}: {
    step: ToolStep;
    agent: NonNullable<ToolStep['agent']>;
    steps: Step[] | undefined;
    choices: ChoiceHandlers;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const isRunning = agent.endedAt === undefined;
    const hasCall = step.input !== '' || step.output !== null;

    return (
        <div className="min-w-0 space-y-2">
            <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setIsOpen((open) => !open)}
                className="w-full min-w-0 rounded-md border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
                <span className="flex items-center gap-2 text-sm font-medium">
                    <StatusDot isRunning={isRunning} />
                    <span className="truncate">
                        {step.description || step.name}
                    </span>
                    <span className="sr-only">
                        {t(
                            isRunning
                                ? 'background_tasks.running'
                                : 'background_tasks.done',
                        )}
                    </span>
                </span>
                <span className="block pl-4 text-xs text-muted-foreground">
                    <ElapsedTime
                        startedAt={agent.startedAt}
                        endedAt={agent.endedAt}
                    />
                </span>
            </button>
            {isOpen && (
                <div className="min-w-0 border-l pl-3">
                    {steps !== undefined && steps.length > 0 ? (
                        <TurnSteps
                            steps={steps}
                            running={isRunning}
                            choices={choices}
                        />
                    ) : hasCall ? (
                        <ToolView step={step} />
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            {t(
                                isRunning
                                    ? 'subagent_view.sub_agent_is_starting'
                                    : 'subagent_view.this_sub_agent_recorded',
                            )}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

function StepMarker({ step }: { step: Step }) {
    const Icon =
        step.kind === 'speaker'
            ? CLI_ICONS[step.cli]
            : step.kind === 'text'
              ? MessageSquare
              : step.kind === 'user'
                ? User
                : (TOOL_ICONS[step.name.toLowerCase()] ?? Wrench);
    const className =
        step.kind === 'tool'
            ? TOOL_STATUS_ICON_CLASS[step.status]
            : 'text-muted-foreground';

    return (
        <span
            aria-hidden="true"
            className="absolute top-1 -left-6 flex size-4 items-center justify-center rounded-full bg-background ring-4 ring-background"
        >
            <Icon aria-hidden="true" className={cn('size-3.5', className)} />
        </span>
    );
}

function activeFilePaths(steps: Step[]): string[] {
    return [
        ...new Set(
            steps.flatMap((step) => {
                if (
                    step.kind !== 'tool' ||
                    step.status !== 'running' ||
                    !FILE_TOOL_NAMES.has(step.name.toLowerCase())
                ) {
                    return [];
                }

                const path = step.input.trim();

                return path === '' || /[\r\n\0]/.test(path) ? [] : [path];
            }),
        ),
    ];
}

function shortFilePath(path: string): string {
    return path.split(/[\\/]/).filter(Boolean).slice(-3).join('/');
}

function toolActionDetail(step: ToolStep): string {
    const detail = step.description.trim() || step.input.trim();

    return conciseText(detail, 120);
}

function conciseText(value: string, maxLength: number): string {
    const concise = value.replace(/\s+/g, ' ').trim();

    return concise.length > maxLength
        ? `${concise.slice(0, maxLength - 1)}…`
        : concise;
}

function mostRecentFailedTool(steps: Step[]): ToolStep | undefined {
    for (let index = steps.length - 1; index >= 0; index--) {
        const step = steps[index];

        if (step.kind === 'tool' && step.status === 'error') {
            return step;
        }
    }

    return undefined;
}

function mostRecentRepeatedTool(
    steps: Step[],
): { step: ToolStep; count: number } | undefined {
    const counts = new Map<string, number>();
    const keyFor = (step: ToolStep) => JSON.stringify([step.name, step.input]);

    for (const step of steps) {
        if (step.kind !== 'tool' || step.input.trim() === '') {
            continue;
        }

        const key = keyFor(step);

        counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    for (let index = steps.length - 1; index >= 0; index--) {
        const step = steps[index];

        if (
            step.kind === 'tool' &&
            step.input.trim() !== '' &&
            (counts.get(keyFor(step)) ?? 0) >= 3
        ) {
            return { step, count: counts.get(keyFor(step)) ?? 0 };
        }
    }

    return undefined;
}

const MEMORY_FILE = /\/\.claude\/projects\/[^/]+\/memory\//;

function editedFiles(steps: Step[]): string[] {
    const paths = steps.flatMap((step) =>
        step.kind === 'tool' &&
        step.change !== undefined &&
        step.status !== 'error' &&
        step.input !== '' &&
        !MEMORY_FILE.test(step.input)
            ? [step.input]
            : [],
    );

    return [...new Set(paths)];
}

export const TurnSteps = memo(function TurnSteps({
    steps,
    running,
    changed,
    choices,
    projectName = '',
    waitingSubagentCount = 0,
    sub,
}: {
    /** What each running sub-agent has done so far, by the id of its card. */
    sub?: Record<string, Step[]>;
    steps: Step[];
    running: boolean;
    changed?: ChangedFile[];
    choices: ChoiceHandlers;
    projectName?: string;
    waitingSubagentCount?: number;
}) {
    const last = steps[steps.length - 1];
    const result = !running && last?.kind === 'text' ? last.text : null;
    const isWaitingForSubagents =
        running && waitingSubagentCount > 0 && last?.kind === 'text';
    const edited = useMemo<ChangedFile[]>(
        () =>
            running
                ? []
                : (changed ??
                  editedFiles(steps).map((path) => ({
                      path,
                      status: 'M',
                      added: null,
                      removed: null,
                  }))),
        [running, changed, steps],
    );
    const timeline = result === null ? steps : steps.slice(0, -1);
    const workingFiles = running ? activeFilePaths(steps) : [];
    const runningTools = running
        ? steps.filter(
              (step): step is ToolStep =>
                  step.kind === 'tool' && step.status === 'running',
          )
        : [];
    const recentFailure = running ? mostRecentFailedTool(steps) : undefined;
    const repeatedTool = running ? mostRecentRepeatedTool(steps) : undefined;

    return (
        <div className="min-w-0 space-y-3">
            {timeline.length > 0 && (
                <ol className="relative min-w-0 space-y-2 pl-6 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
                    {timeline.map((step, index) => {
                        return (
                            <li key={index} className="relative min-w-0">
                                <StepMarker step={step} />
                                {step.kind === 'speaker' ? (
                                    <SpeakerLabel cli={step.cli} />
                                ) : step.kind === 'user' ? (
                                    <UserMessage prompt={step.text} />
                                ) : step.kind === 'text' ? (
                                    <div className="flex min-w-0 items-start gap-2">
                                        <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                                            <StepText
                                                text={step.text}
                                                streaming={
                                                    running &&
                                                    index ===
                                                        steps.length - 1 &&
                                                    step.streaming === true
                                                }
                                                choices={choices}
                                            />
                                        </div>
                                    </div>
                                ) : step.agent !== undefined ? (
                                    <SubagentCard
                                        step={step}
                                        agent={step.agent}
                                        steps={sub?.[step.id]}
                                        choices={choices}
                                    />
                                ) : (
                                    <ToolView step={step} />
                                )}
                            </li>
                        );
                    })}
                    {isWaitingForSubagents ? (
                        <li
                            role="status"
                            className="flex items-center gap-2 text-muted-foreground"
                        >
                            {t('turn_steps.waiting_subagents', {
                                count: waitingSubagentCount,
                            })}
                        </li>
                    ) : (
                        running && (
                            <li
                                role="status"
                                className="flex min-w-0 flex-col gap-1 text-[#d97757]"
                            >
                                <span className="flex items-center gap-2">
                                    <Asterisk
                                        aria-hidden="true"
                                        className="size-4 animate-spin motion-reduce:animate-none"
                                    />
                                    {t('turn_steps.working')}
                                </span>
                                {runningTools.length > 0 && (
                                    <span className="flex min-w-0 flex-wrap gap-1 pl-6">
                                        {runningTools
                                            .slice(0, 3)
                                            .map((step) => {
                                                const detail =
                                                    toolActionDetail(step);

                                                return (
                                                    <code
                                                        key={step.id}
                                                        title={
                                                            detail || step.name
                                                        }
                                                        className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                                                    >
                                                        {step.name}
                                                        {detail !== '' &&
                                                            ` · ${detail}`}
                                                    </code>
                                                );
                                            })}
                                        {runningTools.length > 3 && (
                                            <span className="self-center text-xs text-muted-foreground">
                                                +{runningTools.length - 3}
                                            </span>
                                        )}
                                    </span>
                                )}
                                {workingFiles.length > 0 && (
                                    <span className="flex min-w-0 flex-wrap gap-1 pl-6">
                                        {workingFiles
                                            .slice(0, 3)
                                            .map((path) => (
                                                <code
                                                    key={path}
                                                    title={path}
                                                    className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                                                >
                                                    {shortFilePath(path)}
                                                </code>
                                            ))}
                                        {workingFiles.length > 3 && (
                                            <span className="self-center text-xs text-muted-foreground">
                                                +{workingFiles.length - 3}
                                            </span>
                                        )}
                                    </span>
                                )}
                            </li>
                        )
                    )}
                    {running &&
                        (recentFailure !== undefined || repeatedTool) && (
                            <li
                                role="status"
                                className="flex min-w-0 flex-col gap-1 text-xs"
                            >
                                {recentFailure !== undefined && (
                                    <span className="min-w-0 text-destructive">
                                        {t('turn_steps.recent_tool_failure', {
                                            tool: recentFailure.name,
                                        })}
                                        {recentFailure.output?.trim() !== '' &&
                                            recentFailure.output !== null && (
                                                <span className="text-muted-foreground">
                                                    {' · '}
                                                    {conciseText(
                                                        recentFailure.output,
                                                        160,
                                                    )}
                                                </span>
                                            )}
                                    </span>
                                )}
                                {repeatedTool !== undefined && (
                                    <span className="min-w-0 text-amber-500">
                                        {t('turn_steps.repeated_tool_call', {
                                            count: repeatedTool.count,
                                            tool: repeatedTool.step.name,
                                        })}
                                        {repeatedTool.step.input.trim() !==
                                            '' && (
                                            <span className="text-muted-foreground">
                                                {' · '}
                                                {conciseText(
                                                    repeatedTool.step.input,
                                                    120,
                                                )}
                                            </span>
                                        )}
                                    </span>
                                )}
                            </li>
                        )}
                </ol>
            )}
            {result !== null && (
                <div className="flex min-w-0 items-start gap-2">
                    <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                        <MarkdownContent content={result} choices={choices} />
                    </div>
                </div>
            )}
            {edited.length > 0 && (
                <ChangedFilesCard
                    files={edited}
                    steps={steps}
                    projectName={projectName}
                />
            )}
        </div>
    );
});
