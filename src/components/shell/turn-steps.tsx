import { ChevronRight } from 'lucide-react';
import { memo, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ChoiceHandlers } from '@/components/ai-chat/choice-card';
import { ChatImage } from '@/components/ai-chat/chat-image';
import { MarkdownContent } from '@/components/ai-chat/markdown-content';
import { ChangedFilesCard } from '@/components/shell/changed-files-card';
import { UnifiedDiff } from '@/components/ai-chat/unified-diff';
import { CLI_ICONS, CLIS } from '@/components/shell/chat/cli-options';
import {
    ActivityIcon,
    getActivitySummary,
    isSkillInvocation,
} from '@/components/shell/chat/activity-icon';
import type { AgentCli, ChangedFile, Step } from '@/lib/ide';
import { useTypewriter } from '@/hooks/use-typewriter';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';
import { ProjectRootContext } from '@/contexts/project-root-context';
import { collectAgentChangedFiles } from '@/lib/agent-changed-files';

type ToolStep = Extract<Step, { kind: 'tool' }>;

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
        <div
            className={cn(
                'grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] gap-3 px-3 py-2 [&:not(:first-child)]:border-t',
                label === 'OUT' && 'rounded-sm bg-muted/40',
            )}
        >
            <span className="pt-0.5 font-mono text-xs tracking-wide text-muted-foreground">
                {label}
            </span>
            <pre className="max-h-40 min-w-0 overflow-auto font-mono text-xs/5 text-foreground/90 break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                {children}
            </pre>
        </div>
    );
}

const ToolView = memo(function ToolView({ step }: { step: ToolStep }) {
    const [toggled, setToggled] = useState<boolean | null>(null);
    const open = toggled ?? step.status === 'error';
    const summary = getActivitySummary(step);
    const isSkill = isSkillInvocation(step);
    const hasDetail =
        (step.images?.length ?? 0) > 0 ||
        step.change !== undefined ||
        (!isSkill &&
            (step.input !== '' ||
                (step.output !== null && step.output !== '')));

    return (
        <div className="min-w-0 leading-5">
            <button
                type="button"
                title={summary}
                aria-expanded={open}
                disabled={!hasDetail}
                onClick={() => setToggled(!open)}
                className={cn(
                    'flex w-full max-w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    open && 'bg-muted/60',
                    step.status === 'error' && 'text-destructive',
                )}
            >
                <ActivityIcon step={step} />
                <span className="truncate">{summary}</span>
                {step.status === 'error' && (
                    <span className="shrink-0 text-xs">
                        {t('tool_activity.failed')}
                    </span>
                )}
                <ChevronRight
                    aria-hidden="true"
                    className={cn(
                        'size-3 shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none',
                        open && 'rotate-90',
                        !hasDetail && 'invisible',
                    )}
                />
            </button>
            {hasDetail && (
                <div
                    aria-hidden={!open}
                    inert={!open}
                    className={cn(
                        'grid overflow-hidden transition-[grid-template-rows,opacity,transform] duration-200 ease-out motion-reduce:transition-none',
                        open
                            ? 'grid-rows-[1fr] translate-y-0 opacity-100'
                            : 'pointer-events-none grid-rows-[0fr] -translate-y-1 opacity-0',
                    )}
                >
                    <div className="min-h-0 overflow-hidden">
                        <div className="mt-1 ml-[1.875rem] border-l pl-3">
                            {step.name !== 'Bash' && (
                                <p className="px-3 py-1 font-mono text-xs text-muted-foreground">
                                    {step.name}
                                </p>
                            )}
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
                                !isSkill &&
                                step.input !== '' && (
                                    <ToolRow label="IN">
                                        {step.name === 'Bash' ? (
                                            <ShellCommand
                                                command={step.input}
                                            />
                                        ) : (
                                            step.input
                                        )}
                                    </ToolRow>
                                )
                            )}
                            {!isSkill &&
                                step.output !== null &&
                                step.output !== '' && (
                                    <ToolRow label="OUT">{step.output}</ToolRow>
                                )}
                        </div>
                    </div>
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

function revealSteps(steps: Step[], revealedCharacters: number): Step[] {
    const visible: Step[] = [];
    let remaining = revealedCharacters;

    for (const step of steps) {
        if (step.kind !== 'text') {
            visible.push(step);

            continue;
        }

        const shown = Math.min(step.text.length, remaining);

        if (shown === 0 && step.text.length > 0) {
            break;
        }

        visible.push(
            shown === step.text.length
                ? step
                : { ...step, text: step.text.slice(0, shown) },
        );
        remaining -= shown;

        if (shown < step.text.length) {
            break;
        }
    }

    return visible;
}

type ToolImage = { id: string; source: string; alt: string };

function ToolImageGallery({ images }: { images: ToolImage[] }) {
    if (images.length === 0) {
        return null;
    }

    return (
        <div className="flex min-w-0 flex-nowrap items-start gap-2 overflow-x-auto">
            {images.map((image) => (
                <ChatImage
                    key={image.id}
                    src={image.source}
                    alt={image.alt}
                    className={
                        images.length > 1
                            ? 'my-0 min-w-0 shrink-0 basis-[calc(50%-0.25rem)] grow-0'
                            : undefined
                    }
                />
            ))}
        </div>
    );
}

export const TurnSteps = memo(function TurnSteps({
    steps,
    running,
    changed,
    choices,
    projectName = '',
    animateText = false,
}: {
    steps: Step[];
    running: boolean;
    changed?: ChangedFile[];
    choices: ChoiceHandlers;
    projectName?: string;
    waitingSubagentCount?: number;
    animateText?: boolean;
}) {
    const root = useContext(ProjectRootContext);
    const text = useMemo(
        () =>
            steps
                .filter((step) => step.kind === 'text')
                .map((step) => step.text)
                .join(''),
        [steps],
    );
    const revealed = useTypewriter(text, animateText);
    const visibleSteps = useMemo(
        () =>
            revealed.length === text.length
                ? steps
                : revealSteps(steps, revealed.length),
        [steps, revealed.length, text.length],
    );
    const last = visibleSteps[visibleSteps.length - 1];
    const result =
        !running &&
        visibleSteps.length === steps.length &&
        last?.kind === 'text'
            ? last.text
            : null;
    const edited = useMemo<ChangedFile[]>(
        () => (running ? [] : collectAgentChangedFiles(steps, changed, root)),
        [running, changed, steps, root],
    );
    const timeline = result === null ? visibleSteps : visibleSteps.slice(0, -1);
    const images = useMemo<ToolImage[]>(
        () =>
            timeline.flatMap((step) =>
                step.kind === 'tool'
                    ? (step.images ?? []).map((source, index) => ({
                          id: `${step.id}:${index}`,
                          source,
                          alt: step.name,
                      }))
                    : [],
            ),
        [timeline],
    );

    return (
        <div className="min-w-0 space-y-3">
            {timeline.length > 0 && (
                <ol className="min-w-0 space-y-1">
                    {timeline.map((step, index) => (
                        <li
                            key={
                                step.kind === 'tool'
                                    ? step.id
                                    : `${step.kind}:${index}`
                            }
                            className={cn(
                                'min-w-0',
                                step.kind === 'text' && 'py-2',
                            )}
                        >
                            {step.kind === 'speaker' ? (
                                <SpeakerLabel cli={step.cli} />
                            ) : step.kind === 'text' ? (
                                <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                                    <MarkdownContent
                                        content={step.text}
                                        choices={choices}
                                    />
                                </div>
                            ) : (
                                <ToolView step={step} />
                            )}
                        </li>
                    ))}
                </ol>
            )}
            <ToolImageGallery images={images} />
            {result !== null && (
                <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                    <MarkdownContent content={result} choices={choices} />
                </div>
            )}
            {revealed.length === text.length && edited.length > 0 && (
                <ChangedFilesCard
                    files={edited}
                    steps={steps}
                    projectName={projectName}
                />
            )}
        </div>
    );
});
