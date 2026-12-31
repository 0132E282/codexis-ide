import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const formatElapsed = (milliseconds: number) => {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));

    return seconds < 60
        ? `${seconds}s`
        : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

export function isAgentRunning(agent: { endedAt?: number }): boolean {
    return agent.endedAt === undefined;
}

export function StatusDot({ isRunning }: { isRunning: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                'size-2 shrink-0 rounded-full',
                isRunning ? 'bg-emerald-500' : 'bg-muted-foreground/50',
            )}
        />
    );
}

/** * The time a sub-agent has been working, counting while it has no end. */
export function ElapsedTime({
    startedAt,
    endedAt,
}: {
    startedAt: number;
    endedAt?: number;
}) {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (endedAt !== undefined) {
            return;
        }

        const timer = window.setInterval(() => setNow(Date.now()), 1000);

        return () => window.clearInterval(timer);
    }, [endedAt]);

    return <>{formatElapsed((endedAt ?? now) - startedAt)}</>;
}
