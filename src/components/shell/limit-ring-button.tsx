import type { ComponentType } from 'react';
import { Button } from '@/components/ui/button';
import type { LimitCli } from '@/hooks/use-active-limits';
import { ClaudeIcon, CodexIcon } from '@/icons';
import type { LimitUsage } from '@/lib/ide-auth';
import {
    formatResetTitle,
    limitLabel,
    limitLevel,
    limitWindows,
    SESSION_LABEL,
    WEEK_LABEL,
} from '@/lib/limit-usage';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const PROVIDERS: Record<
    LimitCli,
    {
        label: string;
        Icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
        /** Arc color while the limit has room: the provider's brand color, as on the usage page. */
        stroke: string;
    }
> = {
    claude: { label: 'Claude', Icon: ClaudeIcon, stroke: 'stroke-primary' },
    codex: { label: 'Codex', Icon: CodexIcon, stroke: 'stroke-foreground' },
};

const LEVEL_STROKES = {
    warning: 'stroke-yellow-500',
    danger: 'stroke-red-500',
};

// * Outer ring: the session window (it moves most, and the longer arc shows small steps); inner ring: the weekly window. The inner one still clears the 16px logo.
const SESSION_RADIUS = 14.5;
const WEEK_RADIUS = 11;
const STROKE_WIDTH = 2;

/** One window as a muted track, with its used share drawn over it when the window was read. */
function LimitArc({
    radius,
    limit,
    stroke,
}: {
    radius: number;
    limit: LimitUsage | null;
    stroke: string;
}) {
    const circumference = 2 * Math.PI * radius;
    const percent = Math.min(100, Math.max(0, limit?.percent ?? 0));
    const level = limitLevel(percent);

    return (
        <>
            <circle
                cx="16"
                cy="16"
                r={radius}
                fill="none"
                strokeWidth={STROKE_WIDTH}
                className="stroke-muted-foreground/25"
            />
            {limit !== null && percent > 0 && (
                <circle
                    cx="16"
                    cy="16"
                    r={radius}
                    fill="none"
                    strokeWidth={STROKE_WIDTH}
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - percent / 100)}
                    className={cn(
                        'transition-[stroke-dashoffset]',
                        level === 'normal' ? stroke : LEVEL_STROKES[level],
                    )}
                />
            )}
        </>
    );
}

const describeWindow = (fallbackLabel: string, limit: LimitUsage | null) => {
    if (limit === null) {
        return t('sidebar.limit_window_missing', {
            limit: limitLabel(fallbackLabel),
        });
    }

    const used = t('sidebar.limit_window', {
        limit: limitLabel(limit.label),
        percent: limit.percent,
    });

    return limit.resets === null
        ? used
        : `${used} · ${formatResetTitle(limit.resets)}`;
};

const describe = (
    label: string,
    limits: LimitUsage[] | null | undefined,
    session: LimitUsage | null,
    week: LimitUsage | null,
): string => {
    if (limits === undefined) {
        return t('sidebar.limit_loading', { provider: label });
    }

    if (session === null && week === null) {
        return t('sidebar.limit_unavailable', { provider: label });
    }

    return `${label} · ${describeWindow(SESSION_LABEL, session)} / ${describeWindow(WEEK_LABEL, week)}`;
};

/** A CLI's logo inside two rings: the outer one filled to the session limit used, the inner one to the weekly limit; a window that cannot be read keeps only its track. */
export function LimitRingButton({
    cli,
    limits,
    onClick,
}: {
    cli: LimitCli;
    limits: LimitUsage[] | null | undefined;
    onClick: () => void;
}) {
    const { label, Icon, stroke } = PROVIDERS[cli];
    const { session, week } = limitWindows(limits);
    const description = describe(label, limits, session, week);

    return (
        <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={description}
            title={description}
            onClick={onClick}
            className="relative rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
            <svg
                aria-hidden="true"
                viewBox="0 0 32 32"
                className="absolute inset-0 m-auto size-8 -rotate-90"
            >
                <LimitArc
                    radius={SESSION_RADIUS}
                    limit={session}
                    stroke={stroke}
                />
                <LimitArc radius={WEEK_RADIUS} limit={week} stroke={stroke} />
            </svg>
            <Icon
                aria-hidden
                className={cn(
                    'relative size-3.5',
                    session === null && week === null && 'opacity-60',
                )}
            />
        </Button>
    );
}
