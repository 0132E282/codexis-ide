import { useState } from 'react';
import {
    ElapsedTime,
    StatusDot,
} from '@/components/shell/chat/subagent-status';
import { SubagentView } from '@/components/shell/chat/subagent-view';
import type { Turn } from '@/components/shell/chat/turn';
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
};

/** * Read from the turns, which are saved, so finished sub-agents stay listed after a reload. */
function listAgents(turns: Turn[]): MappedAgent[] {
    return turns.flatMap((turn) =>
        (turn.steps ?? []).flatMap((step) =>
            step.kind === 'tool' && step.agent !== undefined
                ? [
                      {
                          ...step.agent,
                          id: step.id,
                          label: step.description || step.name,
                          done:
                              step.agent.endedAt !== undefined || !turn.running,
                      },
                  ]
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
}: {
    turns: Turn[];
    title: string;
    model: string | null;
    contextTokens: number | null;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const subagents = listAgents(turns);
    const isAnyRunning = subagents.some((agent) => !agent.done);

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
                    {selected ? (
                        <SubagentView
                            id={selected.id}
                            turns={turns}
                            onBack={() => setSelectedId(null)}
                            backLabel={t('subagent_panel.back')}
                        />
                    ) : (
                        <div className="flex min-w-0 items-center">
                            <div className="w-2/5 min-w-0 rounded-md border bg-card px-3 py-2">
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
                                className="w-6 shrink-0 border-t"
                            />
                            <ul className="max-h-[50vh] min-w-0 flex-1 overflow-y-auto">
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
                                            className="w-full min-w-0 rounded-md border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                        >
                                            <span className="flex items-center gap-2 text-sm font-medium">
                                                <StatusDot
                                                    isRunning={!agent.done}
                                                />
                                                <span
                                                    className="truncate"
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
