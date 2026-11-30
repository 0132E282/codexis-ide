import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowLeft, Cpu, MemoryStick, RefreshCw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    AntigravityIcon,
    ClaudeIcon,
    CodexIcon,
    OllamaIcon,
    OpenClawIcon,
} from '@/icons';
import { errorText } from '@/lib/ide';
import { ideAuth, type AuthProvider, type LimitUsage } from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';
import { SessionCleanupPanel } from '@/components/shell/session-cleanup-panel';
import { formatReset, limitColor, limitLabel } from '@/lib/limit-usage';
import {
    ideUsage,
    type CliUsage,
    type MachineResourcesSnapshot,
} from '@/lib/ide-usage';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';

const CLI_LABELS: Record<CliUsage['cli'], string> = {
    claude: 'Claude',
    codex: 'Codex',
    ollama: 'Ollama',
    antigravity: 'Antigravity',
    openclaw: 'OpenClaw',
};

/** Brand color of each CLI: its name and its usage bar. */
const CLI_COLORS: Record<CliUsage['cli'], { text: string; bar: string }> = {
    claude: {
        text: 'text-primary',
        bar: 'bg-primary',
    },
    codex: {
        text: 'text-foreground',
        bar: 'bg-foreground',
    },
    ollama: {
        text: 'text-muted-foreground',
        bar: 'bg-muted-foreground',
    },
    antigravity: {
        text: 'text-foreground/70',
        bar: 'bg-foreground/70',
    },
    openclaw: {
        text: 'text-foreground/50',
        bar: 'bg-foreground/50',
    },
};

const CLI_ICONS = {
    claude: ClaudeIcon,
    codex: CodexIcon,
    ollama: OllamaIcon,
    antigravity: AntigravityIcon,
    openclaw: OpenClawIcon,
};

const formatNumber = (value: number): string =>
    new Intl.NumberFormat('vi').format(value);

const formatShortTime = (seconds: number): string =>
    new Date(seconds * 1000).toLocaleString('vi', {
        dateStyle: 'short',
        timeStyle: 'short',
    });

const formatBytes = (bytes: number): string => {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = bytes / 1024;
    let unitIndex = 0;

    while (size >= 1024 && unitIndex < units.length - 1) {
        size /= 1024;
        unitIndex += 1;
    }

    return `${new Intl.NumberFormat('vi', {
        maximumFractionDigits: 1,
    }).format(size)} ${units[unitIndex]}`;
};

/** One account of a CLI with its own numbers (a CLI with several accounts is shown once per account). */
type AccountRow = {
    key: string;
    id: number;
    label: string;
    usage: CliUsage;
    /** Provider limits: undefined while they load, null when unreadable or not offered. */
    limits: LimitUsage[] | null | undefined;
};

/** AI usage and live machine resources, shown in the app's main content area. */
export function UsagePage({ onClose }: { onClose: () => void }) {
    const [rows, setRows] = useState<AccountRow[] | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [pageTab, setPageTab] = useState<'token_usage' | 'machine_resources'>(
        'token_usage',
    );
    const [chartRange, setChartRange] = useState<'24h' | '7d'>('7d');
    const [resources, setResources] = useState<MachineResourcesSnapshot | null>(
        null,
    );
    const [resourcesFailure, setResourcesFailure] = useState<string | null>(
        null,
    );
    const [resourcesLoading, setResourcesLoading] = useState(false);
    const [resourceRefresh, setResourceRefresh] = useState(0);

    // * Read fresh usage whenever the page is mounted; totals change after every turn.
    useEffect(() => {
        let cancelled = false;
        const setLimitsOf = (key: string, limits: LimitUsage[] | null) =>
            setRows(
                (current) =>
                    current?.map((row) =>
                        row.key === key ? { ...row, limits } : row,
                    ) ?? null,
            );

        setFailure(null);
        ideProfiles
            .list()
            .then(async (all) => {
                const accounts = all.filter(
                    (profile) =>
                        profile.cli === 'claude' ||
                        profile.cli === 'codex' ||
                        profile.cli === 'antigravity',
                );
                const entries = await Promise.all(
                    accounts.map(async (profile) => ({
                        profile,
                        usage: await ideUsage.statsProfile(
                            profile.cli as CliUsage['cli'],
                            profile.id,
                        ),
                        // * Sign-in state: its login name (email) names the account; null when it cannot be read.
                        status: await ideAuth
                            .statusProfile(
                                profile.cli as AuthProvider,
                                profile.id,
                            )
                            .catch(() => null),
                    })),
                );
                // * An account that is not signed in is left out; one whose state cannot be read stays.
                const connected = entries.filter(
                    ({ status }) => status === null || status.loggedIn,
                );
                // * Ollama runs locally: it has no account or sign-in, so its numbers are read for the CLI itself (profile 0).
                const ollamaUsage = await ideUsage.statsProfile('ollama', 0);

                if (cancelled) {
                    return;
                }

                const accountsOf = (cli: string) =>
                    connected.filter(({ profile }) => profile.cli === cli)
                        .length;
                const next = connected.map(
                    ({ profile, usage, status }): AccountRow => {
                        const login = status?.account ?? null;
                        const cli = profile.cli as CliUsage['cli'];

                        return {
                            key: `${cli}:${profile.id}`,
                            id: profile.id,
                            // * "Claude / name" once there are several accounts of that CLI.
                            label:
                                accountsOf(cli) > 1
                                    ? `${CLI_LABELS[cli]} / ${login ?? profile.name}`
                                    : CLI_LABELS[cli],
                            usage,
                            // * Provider usage is read once per account as it arrives.
                            limits:
                                cli === 'claude' || cli === 'codex'
                                    ? undefined
                                    : null,
                        };
                    },
                );

                next.push({
                    key: 'ollama:0',
                    id: 0,
                    label: CLI_LABELS.ollama,
                    usage: ollamaUsage,
                    limits: null,
                });
                setRows(next);

                // * Each account is read with its own login/profile.
                for (const row of next) {
                    if (
                        row.usage.cli !== 'claude' &&
                        row.usage.cli !== 'codex'
                    ) {
                        continue;
                    }

                    const readUsage =
                        row.usage.cli === 'claude'
                            ? ideAuth.claudeUsage(row.id)
                            : ideAuth.codexUsage(row.id);

                    readUsage
                        .then((limits) => {
                            if (!cancelled) {
                                setLimitsOf(row.key, limits);
                            }
                        })
                        .catch(() => !cancelled && setLimitsOf(row.key, null));
                }
            })
            .catch((caught) => !cancelled && setFailure(errorText(caught)));

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (pageTab !== 'machine_resources') {
            return;
        }

        let cancelled = false;
        let requestActive = false;
        const refresh = () => {
            if (requestActive) {
                return;
            }

            requestActive = true;
            ideUsage
                .machineResources()
                .then((snapshot) => {
                    if (!cancelled) {
                        setResources(snapshot);
                        setResourcesFailure(null);
                    }
                })
                .catch((caught: unknown) => {
                    if (!cancelled) {
                        setResourcesFailure(errorText(caught));
                    }
                })
                .finally(() => {
                    requestActive = false;
                    if (!cancelled) {
                        setResourcesLoading(false);
                    }
                });
        };

        setResourcesLoading(resources === null);
        refresh();
        const interval = window.setInterval(refresh, 2000);

        return () => {
            cancelled = true;
            window.clearInterval(interval);
        };
    }, [pageTab, resourceRefresh]);

    const providers = useMemo(() => {
        const grouped = new Map<CliUsage['cli'], CliUsage>();
        for (const row of rows ?? []) {
            const current = grouped.get(row.usage.cli);
            if (!current) {
                grouped.set(row.usage.cli, {
                    ...row.usage,
                    models: [...row.usage.models],
                });
                continue;
            }
            current.turns24h += row.usage.turns24h;
            current.turns7d += row.usage.turns7d;
            current.tokens24h += row.usage.tokens24h;
            current.tokens7d += row.usage.tokens7d;
            current.models = [
                ...new Set([...current.models, ...row.usage.models]),
            ];
            current.dailyTokens = current.dailyTokens.map(
                (tokens, index) => tokens + (row.usage.dailyTokens[index] ?? 0),
            );
            current.hourlyTokens = current.hourlyTokens.map(
                (tokens, index) =>
                    tokens + (row.usage.hourlyTokens[index] ?? 0),
            );
            current.lastUsedAt =
                Math.max(current.lastUsedAt ?? 0, row.usage.lastUsedAt ?? 0) ||
                null;
            current.limitReached ||= row.usage.limitReached;
            current.limitAt =
                Math.max(current.limitAt ?? 0, row.usage.limitAt ?? 0) || null;
        }
        return [...grouped.values()].sort((a, b) => b.tokens7d - a.tokens7d);
    }, [rows]);
    const totalTokens24h = providers.reduce(
        (sum, row) => sum + row.tokens24h,
        0,
    );
    const totalTokens7d = providers.reduce((sum, row) => sum + row.tokens7d, 0);
    const totalTurns7d = providers.reduce((sum, row) => sum + row.turns7d, 0);
    const lastUsedAt = providers.reduce<number | null>(
        (latest, row) =>
            row.lastUsedAt === null
                ? latest
                : Math.max(latest ?? 0, row.lastUsedAt),
        null,
    );

    const memoryPercent =
        resources === null || resources.totalMemoryBytes === 0
            ? 0
            : Math.min(
                  100,
                  (resources.usedMemoryBytes / resources.totalMemoryBytes) *
                      100,
              );

    return (
        <section
            aria-label={t('usage_dialog.ai_statistics')}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
            <header className="flex shrink-0 items-center gap-3 border-b px-4 py-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onClose}
                >
                    <ArrowLeft aria-hidden="true" />
                    {t('common.back')}
                </Button>
                <h1 className="text-base font-semibold">
                    {t('usage_dialog.ai_statistics')}
                </h1>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="w-full px-4 py-5 md:px-6">
                    <div className="mb-4">
                        <h2 className="text-2xl font-semibold tracking-tight">
                            {t('usage_page.heading')}
                        </h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {t('usage_page.description')}
                        </p>
                    </div>
                    <Tabs
                        value={pageTab}
                        onValueChange={(value) =>
                            setPageTab(value as typeof pageTab)
                        }
                    >
                        <TabsList variant="line">
                            <TabsTrigger value="token_usage">
                                {t('usage_page.token_usage')}
                            </TabsTrigger>
                            <TabsTrigger value="machine_resources">
                                {t('usage_page.machine_resources')}
                            </TabsTrigger>
                        </TabsList>
                        <TabsContent
                            value="token_usage"
                            className="space-y-4 pt-4"
                        >
                            {failure !== null ? (
                                <p
                                    role="alert"
                                    className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                                >
                                    {failure}
                                </p>
                            ) : rows === null ? (
                                <p className="rounded-md border bg-card/40 p-3 text-sm text-muted-foreground">
                                    {t('usage_dialog.loading')}
                                </p>
                            ) : rows.length === 0 ? (
                                <p
                                    role="status"
                                    className="rounded-md border bg-card/40 p-4 text-sm text-muted-foreground"
                                >
                                    {t('usage_dialog.no_ai_account_connected')}
                                </p>
                            ) : (
                                <>
                                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                                        <UsageMetric
                                            label={t(
                                                'usage_page.estimated_tokens_7d',
                                            )}
                                            value={formatNumber(totalTokens7d)}
                                            detail={t(
                                                'usage_page.estimated_tokens',
                                            )}
                                        />
                                        <UsageMetric
                                            label={t(
                                                'usage_page.estimated_tokens_24h',
                                            )}
                                            value={formatNumber(totalTokens24h)}
                                            detail={t(
                                                'usage_page.estimated_tokens',
                                            )}
                                        />
                                        <UsageMetric
                                            label={t('usage_page.turns_7d')}
                                            value={formatNumber(totalTurns7d)}
                                        />
                                        <UsageMetric
                                            label={t('usage_page.providers')}
                                            value={String(providers.length)}
                                            detail={
                                                lastUsedAt === null
                                                    ? t('common.not_used')
                                                    : `${t('usage_dialog.last_used')}: ${formatShortTime(lastUsedAt)}`
                                            }
                                        />
                                    </div>

                                    <section className="rounded-lg border bg-card/30">
                                        <div className="border-b px-4 py-3">
                                            <h3 className="font-semibold">
                                                {t('usage_page.provider_usage')}
                                            </h3>
                                            <p className="mt-0.5 text-xs text-muted-foreground">
                                                {t(
                                                    'usage_page.provider_usage_description',
                                                )}
                                            </p>
                                        </div>
                                        <div className="divide-y px-4">
                                            {providers.map((usage) => {
                                                const Icon =
                                                    CLI_ICONS[usage.cli];
                                                const share =
                                                    totalTokens7d === 0
                                                        ? 0
                                                        : usage.tokens7d /
                                                          totalTokens7d;
                                                return (
                                                    <div
                                                        key={usage.cli}
                                                        className="grid gap-2 py-3 sm:grid-cols-[minmax(8rem,0.8fr)_minmax(8rem,1.2fr)_auto] sm:items-center sm:gap-4"
                                                    >
                                                        <div className="flex min-w-0 items-center gap-2">
                                                            <Icon
                                                                aria-hidden="true"
                                                                className="size-4 shrink-0"
                                                            />
                                                            <span
                                                                className={cn(
                                                                    'truncate text-sm font-medium',
                                                                    CLI_COLORS[
                                                                        usage
                                                                            .cli
                                                                    ].text,
                                                                )}
                                                            >
                                                                {
                                                                    CLI_LABELS[
                                                                        usage
                                                                            .cli
                                                                    ]
                                                                }
                                                            </span>
                                                        </div>
                                                        <div className="flex min-w-0 items-center gap-3">
                                                            <div
                                                                role="progressbar"
                                                                aria-label={t(
                                                                    'usage_page.share_of_observed_usage',
                                                                    {
                                                                        provider:
                                                                            CLI_LABELS[
                                                                                usage
                                                                                    .cli
                                                                            ],
                                                                    },
                                                                )}
                                                                aria-valuemin={
                                                                    0
                                                                }
                                                                aria-valuemax={
                                                                    100
                                                                }
                                                                aria-valuenow={Math.round(
                                                                    share * 100,
                                                                )}
                                                                className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
                                                            >
                                                                <div
                                                                    className={cn(
                                                                        'h-full rounded-full',
                                                                        CLI_COLORS[
                                                                            usage
                                                                                .cli
                                                                        ].bar,
                                                                    )}
                                                                    style={{
                                                                        width: `${share * 100}%`,
                                                                    }}
                                                                />
                                                            </div>
                                                            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                                                                {Math.round(
                                                                    share * 100,
                                                                )}
                                                                %
                                                            </span>
                                                        </div>
                                                        <div className="text-xs tabular-nums sm:text-right">
                                                            <span className="font-medium text-foreground">
                                                                {formatNumber(
                                                                    usage.tokens7d,
                                                                )}
                                                            </span>
                                                            <span className="text-muted-foreground">
                                                                {' '}
                                                                {t(
                                                                    'usage_dialog.7_days',
                                                                )}{' '}
                                                                ·{' '}
                                                                {formatNumber(
                                                                    usage.tokens24h,
                                                                )}{' '}
                                                                {t(
                                                                    'usage_dialog.24_hours',
                                                                )}
                                                            </span>
                                                        </div>
                                                        {usage.models.length >
                                                            0 && (
                                                            <p className="truncate text-xs text-muted-foreground sm:col-start-2">
                                                                {usage.models.join(
                                                                    ', ',
                                                                )}
                                                            </p>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </section>

                                    {rows.some(
                                        (row) =>
                                            row.usage.cli === 'claude' ||
                                            row.usage.cli === 'codex',
                                    ) && (
                                        <section className="rounded-lg border bg-card/30">
                                            <div className="border-b px-4 py-3">
                                                <h3 className="font-semibold">
                                                    {t(
                                                        'usage_page.official_limits',
                                                    )}
                                                </h3>
                                                <p className="mt-0.5 text-xs text-muted-foreground">
                                                    {t(
                                                        'usage_page.official_limits_description',
                                                    )}
                                                </p>
                                            </div>
                                            <div className="grid gap-3 p-3 sm:grid-cols-2">
                                                {rows
                                                    .filter(
                                                        (row) =>
                                                            row.usage.cli ===
                                                                'claude' ||
                                                            row.usage.cli ===
                                                                'codex',
                                                    )
                                                    .map((row) => (
                                                        <QuotaCard
                                                            key={row.key}
                                                            row={row}
                                                        />
                                                    ))}
                                            </div>
                                        </section>
                                    )}

                                    <section className="rounded-lg border bg-card/30 p-4">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <h3 className="font-semibold">
                                                    {t('usage_page.analytics')}
                                                </h3>
                                                <p className="mt-0.5 text-xs text-muted-foreground">
                                                    {t(
                                                        'usage_page.estimated_tokens',
                                                    )}
                                                </p>
                                            </div>
                                            <Tabs
                                                value={chartRange}
                                                onValueChange={(value) =>
                                                    setChartRange(
                                                        value as typeof chartRange,
                                                    )
                                                }
                                            >
                                                <TabsList variant="line">
                                                    <TabsTrigger value="24h">
                                                        {t(
                                                            'usage_dialog.24_hours',
                                                        )}
                                                    </TabsTrigger>
                                                    <TabsTrigger value="7d">
                                                        {t(
                                                            'usage_dialog.7_days',
                                                        )}
                                                    </TabsTrigger>
                                                </TabsList>
                                            </Tabs>
                                        </div>
                                        <TokenChart
                                            title={t(
                                                chartRange === '24h'
                                                    ? 'usage_dialog.token_chart_24_hours'
                                                    : 'usage_dialog.token_chart_7_days',
                                            )}
                                            rows={rows}
                                            series={(usage) =>
                                                chartRange === '24h'
                                                    ? usage.hourlyTokens
                                                    : usage.dailyTokens
                                            }
                                            formatLabel={
                                                chartRange === '24h'
                                                    ? formatChartHour
                                                    : formatChartDay
                                            }
                                            labelEvery={
                                                chartRange === '24h' ? 6 : 1
                                            }
                                        />
                                    </section>

                                    <section className="overflow-hidden rounded-lg border bg-card/30">
                                        <div className="border-b px-4 py-3">
                                            <h3 className="font-semibold">
                                                {t('usage_page.breakdown')}
                                            </h3>
                                            <p className="mt-0.5 text-xs text-muted-foreground">
                                                {t(
                                                    'usage_page.breakdown_description',
                                                )}
                                            </p>
                                        </div>
                                        <div className="overflow-x-auto">
                                            <table className="w-full min-w-[38rem] text-sm">
                                                <thead className="text-xs text-muted-foreground">
                                                    <tr className="border-b">
                                                        <th className="px-4 py-2 text-left font-medium">
                                                            {t(
                                                                'usage_page.provider',
                                                            )}
                                                        </th>
                                                        <th className="px-4 py-2 text-left font-medium">
                                                            {t(
                                                                'usage_page.models',
                                                            )}
                                                        </th>
                                                        <th className="px-4 py-2 text-right font-medium">
                                                            {t(
                                                                'usage_dialog.24_hours',
                                                            )}
                                                        </th>
                                                        <th className="px-4 py-2 text-right font-medium">
                                                            {t(
                                                                'usage_dialog.7_days',
                                                            )}
                                                        </th>
                                                        <th className="px-4 py-2 text-right font-medium">
                                                            {t(
                                                                'usage_page.turns_7d',
                                                            )}
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y">
                                                    {providers.map((usage) => {
                                                        const Icon =
                                                            CLI_ICONS[
                                                                usage.cli
                                                            ];
                                                        return (
                                                            <tr key={usage.cli}>
                                                                <td className="px-4 py-2.5">
                                                                    <span className="inline-flex items-center gap-2">
                                                                        <Icon
                                                                            aria-hidden="true"
                                                                            className="size-4"
                                                                        />
                                                                        {
                                                                            CLI_LABELS[
                                                                                usage
                                                                                    .cli
                                                                            ]
                                                                        }
                                                                    </span>
                                                                </td>
                                                                <td className="max-w-64 truncate px-4 py-2.5 text-xs text-muted-foreground">
                                                                    {usage
                                                                        .models
                                                                        .length >
                                                                    0
                                                                        ? usage.models.join(
                                                                              ', ',
                                                                          )
                                                                        : '—'}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-right tabular-nums">
                                                                    {formatNumber(
                                                                        usage.tokens24h,
                                                                    )}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-right tabular-nums">
                                                                    {formatNumber(
                                                                        usage.tokens7d,
                                                                    )}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-right tabular-nums">
                                                                    {formatNumber(
                                                                        usage.turns7d,
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </section>
                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                        {t('usage_dialog.calls_are_counted_on')}
                                    </p>
                                </>
                            )}
                        </TabsContent>
                        <TabsContent value="machine_resources" className="pt-4">
                            <div className="mb-4 flex items-center justify-end gap-3 text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="size-1.5 rounded-full bg-emerald-500" />
                                    {t('usage_page.live_local')}
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={t('usage_page.refresh')}
                                    title={t('usage_page.refresh')}
                                    onClick={() =>
                                        setResourceRefresh((value) => value + 1)
                                    }
                                >
                                    <RefreshCw aria-hidden="true" />
                                </Button>
                            </div>
                            {resourcesFailure !== null && (
                                <p
                                    role="alert"
                                    className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                                >
                                    {resourcesFailure}
                                </p>
                            )}
                            {resources === null ? (
                                <p className="rounded-md border bg-card/40 p-4 text-sm text-muted-foreground">
                                    {resourcesLoading
                                        ? t('usage_page.loading_resources')
                                        : t('usage_page.resources_unavailable')}
                                </p>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                                        <ResourceMetric
                                            icon={Cpu}
                                            label={t('usage_page.system_cpu')}
                                            value={`${resources.cpuPercent.toFixed(1)}%`}
                                        />
                                        <ResourceMetric
                                            icon={Activity}
                                            label={t('usage_page.app_cpu')}
                                            value={
                                                resources.processCpuPercent ===
                                                null
                                                    ? '—'
                                                    : `${resources.processCpuPercent.toFixed(1)}%`
                                            }
                                        />
                                        <ResourceMetric
                                            icon={MemoryStick}
                                            label={t(
                                                'usage_page.system_memory',
                                            )}
                                            value={`${formatBytes(resources.usedMemoryBytes)} / ${formatBytes(resources.totalMemoryBytes)}`}
                                        />
                                        <ResourceMetric
                                            icon={MemoryStick}
                                            label={t('usage_page.app_memory')}
                                            value={
                                                resources.processMemoryBytes ===
                                                null
                                                    ? '—'
                                                    : formatBytes(
                                                          resources.processMemoryBytes,
                                                      )
                                            }
                                        />
                                        <ResourceMetric
                                            icon={Cpu}
                                            label={t('usage_page.cpu_cores')}
                                            value={String(resources.cpuCores)}
                                        />
                                    </div>
                                    <section className="rounded-lg border p-4">
                                        <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                                            <h2 className="font-medium">
                                                {t('usage_page.memory_usage')}
                                            </h2>
                                            <span className="text-muted-foreground tabular-nums">
                                                {memoryPercent.toFixed(1)}%
                                            </span>
                                        </div>
                                        <div
                                            role="progressbar"
                                            aria-label={t(
                                                'usage_page.memory_usage',
                                            )}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={Math.round(
                                                memoryPercent,
                                            )}
                                            className="h-2 overflow-hidden rounded-full bg-muted"
                                        >
                                            <div
                                                className="h-full rounded-full bg-primary"
                                                style={{
                                                    width: `${memoryPercent}%`,
                                                }}
                                            />
                                        </div>
                                        <p className="mt-2 text-xs text-muted-foreground">
                                            {t('usage_page.memory_available', {
                                                amount: formatBytes(
                                                    resources.availableMemoryBytes,
                                                ),
                                            })}
                                        </p>
                                    </section>
                                    <section className="rounded-lg border">
                                        <div className="grid grid-cols-[minmax(0,1fr)_8rem_8rem] gap-3 border-b px-4 py-2 text-xs font-medium uppercase text-muted-foreground">
                                            <span>
                                                {t('usage_page.process')}
                                            </span>
                                            <span className="text-right">
                                                {t('usage_page.cpu')}
                                            </span>
                                            <span className="text-right">
                                                {t('usage_page.memory')}
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-[minmax(0,1fr)_8rem_8rem] gap-3 px-4 py-3 text-sm">
                                            <span className="inline-flex min-w-0 items-center gap-2">
                                                <Activity
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0 text-muted-foreground"
                                                />
                                                <span className="truncate">
                                                    {t('usage_page.app_name')}
                                                </span>
                                            </span>
                                            <span className="text-right tabular-nums">
                                                {resources.processCpuPercent ===
                                                null
                                                    ? '—'
                                                    : `${resources.processCpuPercent.toFixed(1)}%`}
                                            </span>
                                            <span className="text-right tabular-nums">
                                                {resources.processMemoryBytes ===
                                                null
                                                    ? '—'
                                                    : formatBytes(
                                                          resources.processMemoryBytes,
                                                      )}
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-[minmax(0,1fr)_8rem_8rem] gap-3 border-t px-4 py-3 text-sm">
                                            <span className="inline-flex min-w-0 items-center gap-2">
                                                <Activity
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0 text-muted-foreground"
                                                />
                                                <span className="truncate">
                                                    {t(
                                                        'usage_page.load_average',
                                                    )}
                                                </span>
                                            </span>
                                            <span className="col-span-2 text-right tabular-nums">
                                                {resources.loadAverage1m ===
                                                null
                                                    ? '—'
                                                    : resources.loadAverage1m.toFixed(
                                                          2,
                                                      )}
                                            </span>
                                        </div>
                                    </section>
                                </div>
                            )}
                            <div className="mt-4">
                                <SessionCleanupPanel
                                    active={pageTab === 'machine_resources'}
                                />
                            </div>
                        </TabsContent>
                    </Tabs>
                </div>
            </div>
        </section>
    );
}

function ResourceMetric({
    icon: Icon,
    label,
    value,
}: {
    icon: LucideIcon;
    label: string;
    value: string;
}) {
    return (
        <section className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Icon aria-hidden="true" className="size-3.5" />
                {label}
            </span>
            <span className="truncate text-lg font-medium tabular-nums">
                {value}
            </span>
        </section>
    );
}

function UsageMetric({
    label,
    value,
    detail,
}: {
    label: string;
    value: string;
    detail?: string;
}) {
    return (
        <section className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card/30 p-3">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className="truncate text-xl font-semibold tabular-nums">
                {value}
            </span>
            {detail && (
                <span className="truncate text-xs text-muted-foreground">
                    {detail}
                </span>
            )}
        </section>
    );
}

function QuotaCard({ row }: { row: AccountRow }) {
    return (
        <article className="min-w-0 rounded-md border p-3">
            <h4 className="truncate text-sm font-medium">{row.label}</h4>
            {row.limits === undefined ? (
                <p className="mt-2 text-xs text-muted-foreground">
                    {t('usage_dialog.reading_usage')}
                </p>
            ) : row.limits === null ? (
                <p className="mt-2 text-xs text-muted-foreground">
                    {t('usage_page.quota_unavailable')}
                </p>
            ) : row.limits.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                    {t('usage_page.no_quotas_reported')}
                </p>
            ) : (
                <div className="mt-3 flex flex-col gap-3">
                    {row.limits.map((limit) => (
                        <div
                            key={limit.label}
                            className="flex flex-col gap-1.5"
                        >
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                                <span className="min-w-0 font-medium">
                                    {limitLabel(limit.label)}
                                </span>
                                <span className="shrink-0 tabular-nums text-muted-foreground">
                                    <span className="font-medium text-foreground">
                                        {limit.percent}%
                                    </span>
                                    {limit.resets !== null &&
                                        ` · ${t('common.resets_time', { time: formatReset(limit.resets) })}`}
                                </span>
                            </div>
                            <div
                                role="progressbar"
                                aria-label={limit.label}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={limit.percent}
                                className="h-1.5 overflow-hidden rounded-full bg-muted"
                            >
                                <div
                                    className={cn(
                                        'h-full rounded-full',
                                        limitColor(limit.percent),
                                    )}
                                    style={{ width: `${limit.percent}%` }}
                                />
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </article>
    );
}

const CHART_WIDTH = 600;
const CHART_HEIGHT = 160;
const CHART_PADDING = 8;

/** Short day label (`dd/MM`) of the entry `index` of a 7-day series that ends today. */
const formatChartDay = (index: number, length: number): string =>
    new Date(
        Date.now() - (length - 1 - index) * 24 * 60 * 60 * 1000,
    ).toLocaleDateString('vi', { day: '2-digit', month: '2-digit' });

/** Hour label (`HH:00`) of the entry `index` of a 24-hour series that ends in the current hour. */
const formatChartHour = (index: number, length: number): string =>
    new Date(
        Date.now() - (length - 1 - index) * 60 * 60 * 1000,
    ).toLocaleTimeString('vi', { hour: '2-digit', minute: '2-digit' });

/** Line chart of the estimated tokens of each account over time (one series per account), all on one scale. */
function TokenChart({
    title,
    rows,
    series,
    formatLabel,
    labelEvery,
}: {
    title: string;
    rows: AccountRow[];
    series: (usage: CliUsage) => number[];
    /** Label of the point `index` of a series of `length` points. */
    formatLabel: (index: number, length: number) => string;
    /** Only every n-th point gets a label under the chart. */
    labelEvery: number;
}) {
    const length = rows[0] ? series(rows[0].usage).length : 0;
    const largest = Math.max(1, ...rows.flatMap((row) => series(row.usage)));
    const pointX = (index: number) =>
        CHART_PADDING +
        (index / Math.max(1, length - 1)) * (CHART_WIDTH - 2 * CHART_PADDING);
    const pointY = (tokens: number) =>
        CHART_HEIGHT -
        CHART_PADDING -
        (tokens / largest) * (CHART_HEIGHT - 2 * CHART_PADDING);

    return (
        <div className="flex flex-col gap-3 pt-3">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold">{title}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                    {t('usage_dialog.chart_peak', {
                        count: formatNumber(largest),
                    })}
                </span>
            </div>
            <svg
                role="img"
                aria-label={title}
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                className="h-40 w-full"
            >
                {[0, 0.5, 1].map((fraction) => (
                    <line
                        key={fraction}
                        x1={CHART_PADDING}
                        x2={CHART_WIDTH - CHART_PADDING}
                        y1={pointY(largest * fraction)}
                        y2={pointY(largest * fraction)}
                        className="stroke-border"
                        strokeWidth={1}
                    />
                ))}
                {rows.map((row) => (
                    <g
                        key={row.key}
                        className={cn(CLI_COLORS[row.usage.cli].text)}
                    >
                        <polyline
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={series(row.usage)
                                .map(
                                    (tokens, index) =>
                                        `${pointX(index)},${pointY(tokens)}`,
                                )
                                .join(' ')}
                        />
                        {series(row.usage).map((tokens, index) => (
                            <circle
                                key={index}
                                cx={pointX(index)}
                                cy={pointY(tokens)}
                                r={3}
                                fill="currentColor"
                            >
                                <title>
                                    {`${row.label} · ${formatLabel(index, length)}: ${formatNumber(tokens)}`}
                                </title>
                            </circle>
                        ))}
                    </g>
                ))}
            </svg>
            <div className="relative h-4 text-xs text-muted-foreground tabular-nums">
                {Array.from({ length }, (_, index) => index)
                    .filter((index) => (length - 1 - index) % labelEvery === 0)
                    .map((index) => (
                        <span
                            key={index}
                            className="absolute top-0 whitespace-nowrap"
                            style={{
                                left: `${(pointX(index) / CHART_WIDTH) * 100}%`,
                                // * The first and last labels stay inside the chart instead of sticking out of the dialog.
                                transform: `translateX(${index === 0 ? '0' : index === length - 1 ? '-100%' : '-50%'})`,
                            }}
                        >
                            {formatLabel(index, length)}
                        </span>
                    ))}
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {rows.map((row) => (
                    <li
                        key={row.key}
                        className={cn(
                            'flex items-center gap-1.5 font-medium',
                            CLI_COLORS[row.usage.cli].text,
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cn(
                                'size-2 rounded-full',
                                CLI_COLORS[row.usage.cli].bar,
                            )}
                        />
                        {row.label}
                    </li>
                ))}
            </ul>
        </div>
    );
}
