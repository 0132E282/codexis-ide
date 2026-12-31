import { ChartColumn, Check, Star, Users } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { toast } from 'sonner';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { errorText } from '@/lib/ide';
import { ideAuth, type LimitUsage, type QuotaRingCli } from '@/lib/ide-auth';
import { ideProfiles, type Profile } from '@/lib/ide-profiles';
import { ideSettings, SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';
import { Button } from '@/components/ui/button';
import { AntigravityIcon, ClaudeIcon, CodexIcon } from '@/icons';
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
    onManageAccounts,
}: {
    cli: QuotaRingCli;
    limits: LimitUsage[] | null | undefined;
    onClick: () => void;
    onManageAccounts?: () => void;
}) {
    const { label, Icon, stroke } = PROVIDERS[cli];
    const { session, week, month } = limitWindows(limits);
    const windows = [session, week, month].filter((limit) => limit !== null);
    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [accountNames, setAccountNames] = useState<Record<number, string>>(
        {},
    );

    if (windows.length === 0) {
        return null;
    }

    const description = `${label} · ${windows.map(describeWindow).join(' / ')}`;

    const loadProfiles = () => {
        void ideProfiles
            .list()
            .then((all) =>
                setProfiles(all.filter((profile) => profile.cli === cli)),
            )
            .catch((caught) => console.error(errorText(caught)));

        void ideAuth
            .accounts(cli, false)
            .then((accounts) => {
                setAccountNames(
                    Object.fromEntries(
                        accounts.flatMap((item) =>
                            item.status?.account
                                ? [[item.profile.id, item.status.account]]
                                : [],
                        ),
                    ),
                );
            })
            .catch((caught) => console.error(errorText(caught)));
    };

    const selectProfile = async (profile: Profile) => {
        if (profile.active) return;
        try {
            const all = await ideProfiles.select(cli, profile.id);
            setProfiles(all.filter((item) => item.cli === cli));
            window.dispatchEvent(new Event(SETTINGS_SAVED_EVENT));
        } catch (caught) {
            toast.error(errorText(caught));
        }
    };

    const setDefaultCli = async () => {
        try {
            await ideSettings.update({ defaultCli: cli });
            toast.success(t('sidebar.default_cli_saved', { provider: label }));
        } catch (caught) {
            toast.error(errorText(caught));
        }
    };

    return (
        <DropdownMenu onOpenChange={(open) => open && loadProfiles()}>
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
            <DropdownMenuContent
                side="right"
                align="end"
                sideOffset={8}
                className="w-64"
            >
                <DropdownMenuItem onSelect={setDefaultCli}>
                    <Star aria-hidden="true" />
                    {t('sidebar.set_default_cli')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onClick}>
                    <ChartColumn aria-hidden="true" />
                    {t('sidebar.open_statistics')}
                </DropdownMenuItem>
                {profiles.length > 0 && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                            <Icon aria-hidden className="size-3.5 shrink-0" />
                            <span className="truncate">{label}</span>
                        </DropdownMenuLabel>
                        <div className="max-h-60 overflow-y-auto">
                            {profiles.map((profile) => {
                                const accountName = accountNames[profile.id];
                                const title = accountName ?? profile.name;
                                const subtitle =
                                    accountName && accountName !== profile.name
                                        ? profile.name
                                        : null;

                                return (
                                    <DropdownMenuItem
                                        key={profile.id}
                                        title={title}
                                        onSelect={() =>
                                            void selectProfile(profile)
                                        }
                                        className="gap-2.5 py-2"
                                    >
                                        <Icon
                                            aria-hidden
                                            className="size-4 shrink-0"
                                        />
                                        <div className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate leading-tight">
                                                {title}
                                            </span>
                                            {subtitle && (
                                                <span className="truncate text-xs leading-tight text-muted-foreground">
                                                    {subtitle}
                                                </span>
                                            )}
                                        </div>
                                        <Check
                                            aria-hidden="true"
                                            className={cn(
                                                'ml-auto size-4 shrink-0',
                                                profile.active
                                                    ? 'opacity-100'
                                                    : 'opacity-0',
                                            )}
                                        />
                                    </DropdownMenuItem>
                                );
                            })}
                        </div>
                    </>
                )}
                {onManageAccounts && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={onManageAccounts}>
                            <Users aria-hidden="true" />
                            {t('usage_limits.manage_accounts')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
