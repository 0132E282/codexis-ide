import { LoaderCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Turn } from './turn';
import { t } from '@/lib/i18n';

export function TurnActivity({
    turn,
    waitingSubagentCount,
}: {
    turn: Turn;
    waitingSubagentCount: number;
}) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!turn.running) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [turn.running]);

    const currentTool = useMemo(() => {
        const steps = turn.steps ?? [];
        for (let index = steps.length - 1; index >= 0; index--) {
            const step = steps[index];
            if (step.kind === 'tool' && step.status === 'running') return step;
        }
        return undefined;
    }, [turn.steps]);
    if (!turn.running) return null;
    const label = turn.permissions?.length
        ? t('turn_activity.permission')
        : waitingSubagentCount > 0
          ? t('turn_steps.waiting_subagents', { count: waitingSubagentCount })
          : currentTool?.kind === 'tool'
            ? t(
                  /bash|exec_command|command_execution/i.test(currentTool.name)
                      ? 'turn_activity.command'
                      : /^(read|readfile)$/i.test(currentTool.name)
                        ? 'turn_activity.read'
                        : /^(edit|write|apply_patch)$/i.test(currentTool.name)
                          ? 'turn_activity.edit'
                          : /search|grep|glob/i.test(currentTool.name)
                            ? 'turn_activity.search'
                            : 'turn_activity.tool',
                  { name: currentTool.name },
              )
            : turn.answer !== '' || (turn.steps?.length ?? 0) > 0
              ? t('turn_activity.waiting')
              : t('turn_activity.starting');
    const seconds = Math.max(
        0,
        Math.floor((now - (turn.startedAt ?? now)) / 1000),
    );
    const quietSeconds = Math.max(
        0,
        Math.floor(
            (now - (turn.lastActivityAt ?? turn.startedAt ?? now)) / 1000,
        ),
    );
    return (
        <div
            className="min-w-0 space-y-1 text-sm leading-[2] text-muted-foreground"
            data-testid="turn-activity"
        >
            <div role="status" className="flex items-center gap-2">
                <LoaderCircle
                    aria-hidden="true"
                    className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                />
                <span>{label}</span>
                {turn.startedAt !== undefined && (
                    <span
                        aria-hidden="true"
                        className="shrink-0 text-xs tabular-nums"
                    >
                        {Math.floor(seconds / 60)}:
                        {String(seconds % 60).padStart(2, '0')}
                    </span>
                )}
            </div>
            {currentTool?.kind === 'tool' &&
                (currentTool.description || currentTool.input) && (
                    <p className="max-h-20 overflow-auto pl-6 font-mono text-xs leading-[2] whitespace-pre-wrap break-words">
                        {currentTool.description || currentTool.input}
                    </p>
                )}
            {quietSeconds >= 15 && (
                <p className="pl-6 text-xs">
                    {t('turn_activity.quiet', { seconds: quietSeconds })}
                </p>
            )}
        </div>
    );
}
