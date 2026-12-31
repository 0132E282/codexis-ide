import { Square } from 'lucide-react';
import { useState } from 'react';
import {
    ElapsedTime,
    StatusDot,
} from '@/components/shell/chat/subagent-status';
import { SubagentView } from '@/components/shell/chat/subagent-view';
import type { Turn } from '@/components/shell/chat/turn';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { t } from '@/lib/i18n';

type MappedAgent = {
    id: string;
    label: string;
    done: boolean;
    startedAt: number;
    endedAt?: number;
    tokens?: number;
    activity?: string;
};

const LEADING_SETUP =
    /^(?:\s*(?:cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)|(?:export\s+)?\w+=(?:"[^"]*"|'[^']*'|[^\s;&|]*)|env(?=\s))(?:\s*(?:&&|;|\n)|(?=\s))\s*)+/;

function shortCommand(command: string): string {
    const [first] = command
        .trim()
        .replace(LEADING_SETUP, '')
        .split(/\s+(?:&&|\|\||\|)\s+|;\s|\n/);

    return first.replace(/^[^\s"']*\//, '');
}

function describeActivity(steps: Turn['steps']): string | undefined {
    const step = [...(steps ?? [])]
        .reverse()
        .find((item) => item.kind === 'tool' && item.status === 'running');

    if (step?.kind !== 'tool') {
        return undefined;
    }

    const input = step.input.trim();
    const target =
        step.name === 'Bash'
            ? shortCommand(input)
            : /^\/[^\n]*$/.test(input)
              ? input.slice(input.lastIndexOf('/') + 1)
              : input.split('\n')[0];

    return [step.name, step.description || target].filter(Boolean).join(' · ');
}

function toMappedAgent(
    turn: Turn,
    id: string,
    call: { name: string; description: string },
    agent: { startedAt: number; endedAt?: number; tokens?: number },
): MappedAgent {
    const done = agent.endedAt !== undefined || !turn.running;

    return {
        ...agent,
        id,
        label: call.description || call.name,
        done,
        activity: done ? undefined : describeActivity(turn.sub?.[id]),
    };
}

function listAgents(turns: Turn[]): MappedAgent[] {
    return turns.flatMap((turn) =>
        (turn.steps ?? []).flatMap((step) =>
            step.kind === 'tool' && step.agent !== undefined
                ? [toMappedAgent(turn, step.id, step, step.agent)]
                : [],
        ),
    );
}

const formatTokens = (tokens: number) =>
    tokens < 1000 ? `${tokens}` : `${(tokens / 1000).toFixed(1)}k`;

/** * The chip with the number of sub-agents of the chat (nothing before the first one) and the map it opens: the chat on the left, its sub-agents on the right. */
export function AgentMap({
    turns,
    title,
    model,
    contextTokens,
    onStopAll,
}: {
    turns: Turn[];
    title: string;
    model: string | null;
    contextTokens: number | null;
    onStopAll: () => void;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const subagents = listAgents(turns).filter((agent) => !agent.done);
    const isAnyRunning = subagents.length > 0;

    if (subagents.length === 0) {
        return null;
    }

    const selected = subagents.find((agent) => agent.id === selectedId);
    const mainDetails = [
        model,
        contextTokens === null
            ? null
            : t('agent_map.tokens_in_context', {
                  tokens: formatTokens(contextTokens),
              }),
    ]
        .filter(Boolean)
        .join(' · ');

    return (
        <>
            <Button
                type="button"
                variant="outline"
                size="sm"
                className="mr-2 w-fit shrink-0 gap-2 rounded-full"
                onClick={() => {
                    setSelectedId(null);
                    setIsOpen(true);
                }}
            >
                <StatusDot isRunning={isAnyRunning} />
                {t('agent_map.chip', { count: subagents.length })}
            </Button>
            <Dialog open={isOpen} onOpenChange={setIsOpen}>
                <DialogContent className="max-h-[80vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>{t('agent_map.title')}</DialogTitle>
                        <DialogDescription>
                            {t('agent_map.summary', {
                                count: subagents.length,
                            })}
                        </DialogDescription>
                    </DialogHeader>
                    {isAnyRunning && (
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="justify-self-end"
                                >
                                    <Square
                                        aria-hidden="true"
                                        className="size-3.5"
                                    />
                                    {t('agent_map.stop_all')}
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>
                                        {t('agent_map.stop_all_title')}
                                    </AlertDialogTitle>
                                    <AlertDialogDescription>
                                        {t('agent_map.stop_all_description')}
                                    </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>
                                        {t('common.cancel')}
                                    </AlertDialogCancel>
                                    <AlertDialogAction onClick={onStopAll}>
                                        {t('agent_map.stop_all')}
                                    </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    )}
                    {selected ? (
                        <SubagentView
                            id={selected.id}
                            turns={turns}
                            onBack={() => setSelectedId(null)}
                            backLabel={t('subagent_panel.back')}
                        />
                    ) : (
                        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-0">
                            <div className="min-w-0 rounded-[0.75rem] border bg-card px-3 py-2 sm:w-2/5">
                                <p className="flex items-center gap-2 text-sm font-semibold">
                                    <StatusDot
                                        isRunning={turns.some(
                                            (turn) => turn.running,
                                        )}
                                    />
                                    <span className="truncate" title={title}>
                                        {title}
                                    </span>
                                </p>
                                {mainDetails !== '' && (
                                    <p className="truncate pl-4 text-xs text-muted-foreground">
                                        {mainDetails}
                                    </p>
                                )}
                            </div>
                            <span
                                aria-hidden="true"
                                className="hidden w-6 shrink-0 border-t sm:block"
                            />
                            <ul className="max-h-[50vh] min-w-0 overflow-x-hidden overflow-y-auto sm:flex-1">
                                {subagents.map((agent) => (
                                    <li
                                        key={agent.id}
                                        className="relative py-1 pl-6 before:absolute before:top-1/2 before:left-0 before:w-6 before:border-t after:absolute after:inset-y-0 after:left-0 after:border-l first:after:top-1/2 last:after:bottom-1/2"
                                    >
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSelectedId(agent.id)
                                            }
                                            className="w-full min-w-0 rounded-[0.75rem] border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                                        >
                                            <span className="flex items-center gap-2 text-sm font-medium">
                                                <StatusDot
                                                    isRunning={!agent.done}
                                                />
                                                <span
                                                    className="min-w-0 truncate"
                                                    title={agent.label}
                                                >
                                                    {agent.label}
                                                </span>
                                                <span className="sr-only">
                                                    {t(
                                                        agent.done
                                                            ? 'background_tasks.done'
                                                            : 'background_tasks.running',
                                                    )}
                                                </span>
                                            </span>
                                            <span className="block truncate pl-4 text-xs text-muted-foreground">
                                                {(agent.endedAt !== undefined ||
                                                    !agent.done) && (
                                                    <ElapsedTime
                                                        startedAt={
                                                            agent.startedAt
                                                        }
                                                        endedAt={agent.endedAt}
                                                    />
                                                )}
                                                {agent.tokens !== undefined &&
                                                    ` · ${t('agent_map.tokens', { tokens: formatTokens(agent.tokens) })}`}
                                            </span>
                                            {agent.activity !== undefined && (
                                                <span
                                                    className="block truncate pl-4 font-mono text-xs text-muted-foreground"
                                                    title={agent.activity}
                                                >
                                                    {agent.activity}
                                                </span>
                                            )}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
