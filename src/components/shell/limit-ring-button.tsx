import type { ComponentType } from 'react';
import { Button } from '@/components/ui/button';
import { AntigravityIcon, ClaudeIcon, CodexIcon } from '@/icons';
import type { LimitUsage, QuotaRingCli } from '@/lib/ide-auth';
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
    QuotaRingCli,
    {
        label: string;
        Icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
        stroke: string;
    }
> = {
    claude: { label: 'Claude', Icon: ClaudeIcon, stroke: 'stroke-primary' },
    codex: { label: 'Codex', Icon: CodexIcon, stroke: 'stroke-foreground' },
    antigravity: {
        label: 'Antigravity',
        Icon: AntigravityIcon,
        stroke: 'stroke-chart-3',
    },
};

const LEVEL_STROKES = {
    warning: 'stroke-yellow-500',
    danger: 'stroke-red-500',
};

const SESSION_RADIUS = 14.5;
const WEEK_RADIUS = 11;
const STROKE_WIDTH = 2;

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
                        'transition-[stroke-dashoffset,stroke] duration-300 ease-out motion-reduce:transition-none',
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

export function LimitRingButton({
    cli,
    limits,
    onClick,
}: {
    cli: QuotaRingCli;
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
            className="relative rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground motion-reduce:transition-none"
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
                    'relative size-3.5 transition-opacity duration-150 motion-reduce:transition-none',
                    session === null && week === null && 'opacity-60',
                )}
            />
        </Button>
    );
}
