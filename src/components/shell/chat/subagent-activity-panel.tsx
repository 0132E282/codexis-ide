import { Check, ChevronRight, PanelRightClose, Users } from 'lucide-react';
import { useState } from 'react';
import { SubagentView } from '@/components/shell/chat/subagent-view';
import type { Turn } from '@/components/shell/chat/turn';
import { Button } from '@/components/ui/button';
import type { Subagent } from '@/lib/ide';
import { t } from '@/lib/i18n';

export function SubagentActivityPanel({
    subagents,
    turns,
}: {
    subagents: Subagent[];
    turns: Turn[];
}) {
    const [isOpen, setIsOpen] = useState(true);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const runningCount = subagents.filter((agent) => !agent.done).length;
    const sortedSubagents = [
        ...subagents.filter((agent) => !agent.done),
        ...subagents.filter((agent) => agent.done),
    ];
    const selectedAgent = subagents.find((agent) => agent.id === selectedId);

    if (subagents.length === 0) return null;

    if (!isOpen) {
        return (
            <Button
                type="button"
                variant="outline"
                size="sm"
                className="absolute top-3 right-3 z-10 gap-2 shadow-md"
                onClick={() => setIsOpen(true)}
                aria-label={t('subagent_panel.show')}
            >
                <Users aria-hidden="true" className="size-4" />
                {runningCount}
            </Button>
        );
    }

    return (
        <aside
            aria-label={t('subagents.title')}
            className="absolute top-3 right-3 z-10 flex max-h-[min(60%,32rem)] w-80 max-w-[calc(100%-1.5rem)] flex-col rounded-lg border bg-popover text-popover-foreground shadow-lg"
        >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="truncate text-sm font-semibold">
                        {t('subagents.title')}
                    </h2>
                    <span
                        className={
                            runningCount > 0
                                ? 'shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary'
                                : 'shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground'
                        }
                    >
                        {runningCount > 0
                            ? `${runningCount}/${subagents.length} ${t('background_tasks.running')}`
                            : t('subagent_panel.all_done')}
                    </span>
                </div>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('subagent_panel.hide')}
                    title={t('subagent_panel.hide')}
                    onClick={() => setIsOpen(false)}
                >
                    <PanelRightClose aria-hidden="true" />
                </Button>
            </div>
            <div className="min-h-0 overflow-y-auto p-3">
                {selectedAgent ? (
                    <SubagentView
                        id={selectedAgent.id}
                        turns={turns}
                        onBack={() => setSelectedId(null)}
                        backLabel={t('subagent_panel.back')}
                    />
                ) : (
                    <ul className="space-y-1">
                        {sortedSubagents.map((agent) => {
                            const steps = turns.find(
                                (turn) => turn.sub?.[agent.id],
                            )?.sub?.[agent.id];
                            const latest = steps?.[steps.length - 1];
                            const activity =
                                latest?.kind === 'text'
                                    ? latest.text
                                    : latest?.kind === 'tool'
                                      ? latest.description || latest.name
                                      : '';
                            return (
                                <li key={agent.id}>
                                    <button
                                        type="button"
                                        className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                        onClick={() => setSelectedId(agent.id)}
                                    >
                                        <span
                                            aria-hidden="true"
                                            className="mt-1 flex size-4 shrink-0 items-center justify-center"
                                        >
                                            {agent.done ? (
                                                <Check className="size-3.5 text-muted-foreground" />
                                            ) : (
                                                <span className="size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
                                            )}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span
                                                title={agent.label}
                                                className={`line-clamp-2 text-sm font-medium break-words ${
                                                    agent.done
                                                        ? 'text-muted-foreground'
                                                        : ''
                                                }`}
                                            >
                                                {agent.label}
                                            </span>
                                            {(activity || !agent.done) && (
                                                <span className="block truncate text-xs text-muted-foreground">
                                                    {activity ||
                                                        t(
                                                            'subagent_view.sub_agent_is_starting',
                                                        )}
                                                </span>
                                            )}
                                        </span>
                                        <span className="sr-only">
                                            {t(
                                                agent.done
                                                    ? 'background_tasks.done'
                                                    : 'background_tasks.running',
                                            )}
                                        </span>
                                        <ChevronRight
                                            aria-hidden="true"
                                            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                                        />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </aside>
    );
}
