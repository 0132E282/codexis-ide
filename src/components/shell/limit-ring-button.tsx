import { ChartColumn, Star } from 'lucide-react';
import type { ComponentType } from 'react';
import { toast } from 'sonner';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { errorText } from '@/lib/ide';
import { ideSettings } from '@/lib/ide-settings';
import { Button } from '@/components/ui/button';
import { AntigravityIcon, ClaudeIcon, CodexIcon } from '@/icons';
import type { LimitUsage, QuotaRingCli } from '@/lib/ide-auth';
import {
    formatResetTitle,
    limitLabel,
    limitLevel,
    limitWindows,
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

const OUTER_RADIUS = 15;
const RING_SPACING = 2.75;
const STROKE_WIDTH = 1.5;

function LimitArc({
    radius,
    limit,
    stroke,
}: {
    radius: number;
    limit: LimitUsage;
    stroke: string;
}) {
    const circumference = 2 * Math.PI * radius;
    const percent = Math.min(100, Math.max(0, limit.percent));
    const level = limitLevel(percent);

    return (
        <>
            <circle
                cx="16"
                cy="16"
                r={radius}
                fill="none"
                strokeWidth={STROKE_WIDTH}
                className="stroke-muted-foreground/20"
            />
            {percent > 0 && (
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

const describeWindow = (limit: LimitUsage): string => {
    const used = t('sidebar.limit_window', {
        limit: limitLabel(limit.label),
        percent: limit.percent,
    });

    return limit.resets === null
        ? used
        : `${used} · ${formatResetTitle(limit.resets)}`;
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
    const { session, week, month } = limitWindows(limits);
    const windows = [session, week, month].filter((limit) => limit !== null);

    if (windows.length === 0) {
        return null;
    }

    const description = `${label} · ${windows.map(describeWindow).join(' / ')}`;

    const setDefaultCli = async () => {
        try {
            await ideSettings.update({ defaultCli: cli });
            toast.success(t('sidebar.default_cli_saved', { provider: label }));
        } catch (caught) {
            toast.error(errorText(caught));
        }
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={description}
                    title={description}
                    className="relative rounded-full text-muted-foreground transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[state=open]:bg-sidebar-accent motion-reduce:transition-none"
                >
                    <svg
                        aria-hidden="true"
                        viewBox="0 0 32 32"
                        className="absolute inset-0 m-auto size-8 -rotate-90"
                    >
                        {windows.map((limit, index) => (
                            <LimitArc
                                key={limit.label}
                                radius={OUTER_RADIUS - index * RING_SPACING}
                                limit={limit}
                                stroke={stroke}
                            />
                        ))}
                    </svg>
                    <Icon
                        aria-hidden
                        className={cn(
                            'relative',
                            windows.length === 1 && 'size-4.5',
                            windows.length === 2 && 'size-4',
                            windows.length === 3 && 'size-3.5',
                        )}
                    />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" sideOffset={8}>
                <DropdownMenuItem onSelect={setDefaultCli}>
                    <Star aria-hidden="true" />
                    {t('sidebar.set_default_cli')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onClick}>
                    <ChartColumn aria-hidden="true" />
                    {t('sidebar.open_statistics')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
