import { ArrowLeft, ArrowRight, LoaderCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ComponentType } from 'react';
import {
    AntigravityIcon,
    ClaudeIcon,
    CodexIcon,
    OllamaIcon,
    OpenClawIcon,
} from '@/icons';
import type { ChosenPlans } from '@/components/shell/usage-limits';
import { t, useLanguage } from '@/lib/i18n';
import type { AgentCli } from '@/lib/ide';
import type { DailyUsage, SessionLogUsage } from '@/lib/ide-usage';
import {
    cacheSavingsOf,
    costOf,
    resolvePricing,
    type ModelPrice,
} from '@/lib/model-pricing';
import { cn } from '@/lib/utils';

type Range = '7d' | '30d' | '90d' | 'all';
type Metric = 'cost' | 'tokens';

const RANGES: { value: Range; label: string; days: number | null }[] = [
    { value: '7d', label: '7d', days: 7 },
    { value: '30d', label: '30d', days: 30 },
    { value: '90d', label: '90d', days: 90 },
    { value: 'all', label: 'usage_tab.range_all', days: null },
];

export const CLI_LABELS: Record<AgentCli, string> = {
    claude: 'Claude Code',
    codex: 'Codex',
    ollama: 'Ollama',
    antigravity: 'Antigravity',
    openclaw: 'OpenClaw',
};

// * Theme chart tokens, so the series follow the light, dark or imported theme.
const CLI_COLORS: Record<AgentCli, { text: string; background: string }> = {
    claude: { text: 'text-chart-1', background: 'bg-chart-1' },
    codex: { text: 'text-chart-2', background: 'bg-chart-2' },
    antigravity: { text: 'text-chart-3', background: 'bg-chart-3' },
    ollama: { text: 'text-chart-4', background: 'bg-chart-4' },
    openclaw: { text: 'text-chart-5', background: 'bg-chart-5' },
};

const CLI_ICONS: Record<AgentCli, ComponentType<{ className?: string }>> = {
    claude: ClaudeIcon,
    codex: CodexIcon,
    ollama: OllamaIcon,
    antigravity: AntigravityIcon,
    openclaw: OpenClawIcon,
};

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const WORKSPACES_SHOWN = 7;

/** Days since 1970-01-01 in the local time zone, the way the backend groups the history. */
const localToday = () =>
    Math.floor(
        (Date.now() - new Date().getTimezoneOffset() * 60_000) /
            DAY_MILLISECONDS,
    );

/** Tokens of one CLI, model and workspace on one local day. */
export type UsageRow = {
    day: number;
    cli: AgentCli;
    model: string | null;
    workspace: string | null;
    input: number;
    cacheWrite: number;
    cacheRead: number;
    output: number;
    /** Counted from the length of the text (about 4 characters per token), not read from a CLI log. */
    isEstimated: boolean;
};

/**
 * Claude Code and Codex come from their session logs (real counts); the other CLIs from the IDE's own estimate.
 * When the logs cannot be read, every CLI falls back to the estimate. Null while nothing has arrived yet.
 */
export function buildUsageRows(
    logs: SessionLogUsage[] | null,
    hasLogsFailed: boolean,
    history: DailyUsage[] | null,
): UsageRow[] | null {
    const estimated = (row: DailyUsage): UsageRow => ({
        day: row.day,
        cli: row.cli,
        model: row.model,
        workspace: null,
        input: row.inputTokens,
        cacheWrite: 0,
        cacheRead: 0,
        output: row.outputTokens,
        isEstimated: true,
    });

    if (logs !== null) {
        return [
            ...logs.map((row): UsageRow => ({
                day: row.day,
                cli: row.cli,
                model: row.model,
                workspace: row.workspace,
                input: row.inputTokens,
                cacheWrite: row.cacheWriteTokens,
                cacheRead: row.cacheReadTokens,
                output: row.outputTokens,
                isEstimated: false,
            })),
            ...(history ?? [])
                .filter((row) => row.cli !== 'claude' && row.cli !== 'codex')
                .map(estimated),
        ];
    }

    return hasLogsFailed && history !== null ? history.map(estimated) : null;
}

/** Tokens and API-rate cost of one group; `cost` is null when nothing in it has a known price. */
type Group = {
    tokens: number;
    cost: number | null;
    /** Some of it was priced by an assumed family, or its tokens are estimated. */
    isAssumed: boolean;
};

const emptyGroup = (): Group => ({ tokens: 0, cost: null, isAssumed: false });

const addTo = (
    group: Group,
    tokens: number,
    cost: number | null,
    isAssumed: boolean,
) => {
    group.tokens += tokens;
    group.cost = cost === null ? group.cost : (group.cost ?? 0) + cost;
    group.isAssumed = group.isAssumed || isAssumed;
};

function summarize(
    rows: UsageRow[],
    range: Range,
    today: number,
    prices: ModelPrice[],
) {
    const firstRecorded = rows.reduce(
        (first, row) => Math.min(first, row.day),
        today,
    );
    const fixedDays = RANGES.find((item) => item.value === range)?.days;
    const length = fixedDays ?? Math.max(1, today - firstRecorded + 1);
    const start = today - length + 1;
    const previousStart = start - length;
    const providers = new Map<AgentCli, Group>();
    const models = new Map<
        string,
        Group & { key: string; cli: AgentCli; model: string | null }
    >();
    const workspaces = new Map<string, Group & { name: string }>();
    const dailyTokens = new Map<AgentCli, number[]>();
    const dailyCost = new Map<AgentCli, number[]>();
    const totals = {
        processed: 0,
        input: 0,
        cached: 0,
        uncached: 0,
        output: 0,
        cost: 0,
        previousCost: 0,
        savings: 0,
        assumedTokens: 0,
        unpricedTokens: 0,
    };

    for (const row of rows) {
        const tokens = row.input + row.cacheWrite + row.cacheRead + row.output;
        const pricing = resolvePricing(row.cli, row.model, prices);
        const cost =
            pricing.kind === 'priced'
                ? costOf(row, pricing.price)
                : pricing.kind === 'free'
                  ? 0
                  : null;
        const isAssumed =
            row.isEstimated || (pricing.kind === 'priced' && pricing.assumed);

        if (row.day >= previousStart && row.day < start) {
            totals.previousCost += cost ?? 0;
        }

        if (row.day < start || row.day > today) {
            continue;
        }

        const index = row.day - start;
        const provider = providers.get(row.cli) ?? emptyGroup();
        const modelKey = `${row.cli}\u0000${row.model ?? ''}`;
        const model = models.get(modelKey) ?? {
            ...emptyGroup(),
            key: modelKey,
            cli: row.cli,
            model: row.model,
        };
        const tokenSeries =
            dailyTokens.get(row.cli) ?? new Array<number>(length).fill(0);
        const costSeries =
            dailyCost.get(row.cli) ?? new Array<number>(length).fill(0);

        addTo(provider, tokens, cost, isAssumed);
        addTo(model, tokens, cost, isAssumed);
        providers.set(row.cli, provider);
        models.set(modelKey, model);
        tokenSeries[index] += tokens;
        costSeries[index] += cost ?? 0;
        dailyTokens.set(row.cli, tokenSeries);
        dailyCost.set(row.cli, costSeries);

        if (row.workspace !== null) {
            const workspace = workspaces.get(row.workspace) ?? {
                ...emptyGroup(),
                name: row.workspace,
            };

            addTo(workspace, tokens, cost, isAssumed);
            workspaces.set(row.workspace, workspace);
        }

        totals.processed += tokens;
        totals.input += row.input + row.cacheWrite + row.cacheRead;
        totals.cached += row.cacheRead;
        totals.uncached += row.input + row.cacheWrite;
        totals.output += row.output;
        totals.cost += cost ?? 0;
        totals.savings +=
            pricing.kind === 'priced'
                ? cacheSavingsOf(row.cacheRead, pricing.price)
                : 0;
        totals.assumedTokens += isAssumed && cost !== null ? tokens : 0;
        totals.unpricedTokens += cost === null ? tokens : 0;
    }

    return {
        length,
        start,
        today,
        ...totals,
        // * "All" has no earlier period to compare with.
        previousCost: fixedDays === undefined ? null : totals.previousCost,
        providers: [...providers.entries()]
            .map(([cli, group]) => ({ cli, ...group }))
            .filter((provider) => provider.tokens > 0),
        models: [...models.values()],
        workspaces: [...workspaces.values()],
        dailyTokens,
        dailyCost,
    };
}

type Summary = ReturnType<typeof summarize>;

function useFormatters() {
    const language = useLanguage();

    return useMemo(() => {
        const compact = new Intl.NumberFormat(language, {
            notation: 'compact',
            maximumFractionDigits: 1,
        });
        const percent = new Intl.NumberFormat(language, {
            style: 'percent',
            maximumFractionDigits: 0,
        });
        const signedPercent = new Intl.NumberFormat(language, {
            style: 'percent',
            maximumFractionDigits: 0,
            signDisplay: 'exceptZero',
        });
        // * The dollar sign always leads ("$1.788" in Vietnamese too, where the currency style puts "US$" after); the digits follow the app language.
        const cents = new Intl.NumberFormat(language, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
        const dollars = new Intl.NumberFormat(language, {
            maximumFractionDigits: 0,
        });
        const date = new Intl.DateTimeFormat(language, {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
        });

        return {
            tokens: (value: number) => compact.format(value),
            percent: (value: number) => percent.format(value),
            change: (value: number) => signedPercent.format(value),
            // * Whole dollars from $100 up, as the reference shows; cents below.
            usd: (value: number) =>
                '$' +
                (Math.abs(value) >= 100
                    ? dollars.format(value)
                    : cents.format(value)),
            day: (day: number) => date.format(new Date(day * DAY_MILLISECONDS)),
        };
    }, [language]);
}

type Formatters = ReturnType<typeof useFormatters>;

/** A cost with "~" when part of it rests on an assumed price or estimated tokens, "—" when it has no price. */
const costText = (group: Group, format: Formatters) =>
    group.cost === null
        ? '—'
        : `${group.isAssumed ? '~' : ''}${format.usd(group.cost)}`;

function SegmentedControl<Value extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: Value;
    options: { value: Value; label: string }[];
    onChange: (value: Value) => void;
}) {
    return (
        <div
            role="radiogroup"
            aria-label={label}
            className="flex shrink-0 rounded-md bg-muted/60 p-0.5"
        >
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={value === option.value}
                    onClick={() => onChange(option.value)}
                    className={cn(
                        'h-7 rounded-sm px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        value === option.value
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                    )}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

const CHART_WIDTH = 720;
const CHART_HEIGHT = 200;
const CHART_TICKS = [0, 1 / 3, 2 / 3, 1];

/** A smooth curve through the points (Catmull-Rom as cubic Béziers), its control points kept inside the chart. */
function smoothPath(points: [number, number][], move: boolean): string {
    const clampY = (y: number) => Math.min(CHART_HEIGHT, Math.max(0, y));
    const parts = points.map(([x, y], index) => {
        if (index === 0) {
            return `${move ? 'M' : 'L'}${x},${y}`;
        }

        const [x0, y0] = points[Math.max(0, index - 2)];
        const [x1, y1] = points[index - 1];
        const [x3, y3] = points[Math.min(points.length - 1, index + 1)];

        return `C${x1 + (x - x0) / 6},${clampY(y1 + (y - y0) / 6)} ${x - (x3 - x1) / 6},${clampY(y - (y3 - y1) / 6)} ${x},${y}`;
    });

    return parts.join(' ');
}

/** Stacked smooth area chart per provider, of the daily cost or tokens. */
function DailyChart({
    summary,
    metric,
    format,
}: {
    summary: Summary;
    metric: Metric;
    format: Formatters;
}) {
    const { length, start, providers } = summary;
    const series = metric === 'cost' ? summary.dailyCost : summary.dailyTokens;
    const totals = Array.from({ length }, (_, index) =>
        providers.reduce(
            (sum, provider) => sum + (series.get(provider.cli)?.[index] ?? 0),
            0,
        ),
    );
    const largest = Math.max(metric === 'cost' ? 0.01 : 1, ...totals);
    const pointX = (index: number) =>
        length === 1 ? CHART_WIDTH / 2 : (index / (length - 1)) * CHART_WIDTH;
    const pointY = (value: number) =>
        CHART_HEIGHT - (value / largest) * CHART_HEIGHT;
    const valueText =
        metric === 'cost'
            ? (value: number) => format.usd(value)
            : (value: number) => format.tokens(value);
    const lower = new Array<number>(length).fill(0);
    // * The largest provider at the bottom, each band laid on the ones below it.
    const bands = [...providers]
        .sort((left, right) => right.tokens - left.tokens)
        .map((provider) => {
            const values = series.get(provider.cli) ?? [];
            const bottom = [...lower];
            const top = bottom.map(
                (value, index) => value + (values[index] ?? 0),
            );

            top.forEach((value, index) => {
                lower[index] = value;
            });

            const upper = top.map((value, index): [number, number] => [
                pointX(index),
                pointY(value),
            ]);
            const base = bottom
                .map((value, index): [number, number] => [
                    pointX(index),
                    pointY(value),
                ])
                .reverse();

            return {
                cli: provider.cli,
                area: `${smoothPath(upper, true)} ${smoothPath(base, false)} Z`,
                line: smoothPath(upper, true),
            };
        });
    const labelDays = [
        ...new Set([0, Math.floor((length - 1) / 2), length - 1]),
    ];
    const caption =
        metric === 'cost'
            ? t('usage_cost.daily_cost', { days: length })
            : t('usage_cost.daily_tokens', { days: length });

    return (
        <figure className="flex min-w-0 flex-col gap-1">
            <figcaption className="sr-only">{caption}</figcaption>
            <div className="grid grid-cols-[auto_1fr] gap-x-3">
                <div className="flex h-36 flex-col-reverse justify-between text-right text-xs text-muted-foreground tabular-nums">
                    {CHART_TICKS.map((fraction) => (
                        <span key={fraction} className="leading-none">
                            {valueText(largest * fraction)}
                        </span>
                    ))}
                </div>
                <svg
                    role="img"
                    aria-label={caption}
                    viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                    preserveAspectRatio="none"
                    className="h-36 w-full overflow-visible"
                >
                    {CHART_TICKS.slice(1).map((fraction) => (
                        <line
                            key={fraction}
                            x1={0}
                            x2={CHART_WIDTH}
                            y1={pointY(largest * fraction)}
                            y2={pointY(largest * fraction)}
                            className="stroke-border/50"
                            strokeWidth={1}
                            strokeDasharray="2 4"
                            vectorEffect="non-scaling-stroke"
                        />
                    ))}
                    {bands.map((band) => (
                        <g key={band.cli} className={CLI_COLORS[band.cli].text}>
                            <path
                                d={band.area}
                                fill="currentColor"
                                fillOpacity={0.18}
                            />
                            <path
                                d={band.line}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth={1.5}
                                strokeLinejoin="round"
                                vectorEffect="non-scaling-stroke"
                            />
                        </g>
                    ))}
                    <line
                        x1={0}
                        x2={CHART_WIDTH}
                        y1={CHART_HEIGHT}
                        y2={CHART_HEIGHT}
                        className="stroke-border"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                    />
                </svg>
                <span />
                <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                    {labelDays.map((index) => (
                        <span key={index}>{format.day(start + index)}</span>
                    ))}
                </div>
            </div>
        </figure>
    );
}

function Stat({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="truncate text-xs text-muted-foreground">{label}</dt>
            <dd className="truncate text-sm font-semibold tabular-nums">
                {value}
            </dd>
        </div>
    );
}

const SECTION_TITLE =
    'text-xs font-medium tracking-wide text-muted-foreground uppercase';

/**
 * Tokens over a chosen range and what they would cost at API rates: header, cost and providers beside a daily chart, stats strip, and the model and workspace tables.
 * Claude Code and Codex counts are read from their session logs; the other CLIs are estimated by the IDE.
 */
export function TokenAnalytics({
    rows,
    failure,
    isScanning,
    prices,
    plans,
}: {
    /** Null while nothing has been read yet. */
    rows: UsageRow[] | null;
    failure: string | null;
    isScanning: boolean;
    prices: ModelPrice[];
    plans: ChosenPlans;
}) {
    const [range, setRange] = useState<Range>('30d');
    const [metric, setMetric] = useState<Metric>('cost');
    const format = useFormatters();
    const summary = useMemo(
        () =>
            rows === null ? null : summarize(rows, range, localToday(), prices),
        [rows, range, prices],
    );
    const change =
        summary === null ||
        summary.previousCost === null ||
        summary.previousCost === 0
            ? null
            : (summary.cost - summary.previousCost) / summary.previousCost;
    // * Subscription plans pay no per-token price: shown only when every CLI with a cost has a plan chosen in the settings.
    const isCostToYouZero =
        summary !== null &&
        plans !== null &&
        summary.providers.every(
            (provider) =>
                provider.cost === null ||
                provider.cost === 0 ||
                ((provider.cli === 'claude' || provider.cli === 'codex') &&
                    plans[provider.cli] !== ''),
        ) &&
        summary.providers.some(
            (provider) => provider.cli === 'claude' || provider.cli === 'codex',
        );

    return (
        <section
            aria-labelledby="token-usage-title"
            className="flex flex-col gap-5"
        >
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 id="token-usage-title" className={SECTION_TITLE}>
                        {t('usage_cost.title')}
                    </h2>
                    {isScanning && (
                        <span
                            role="status"
                            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                        >
                            <LoaderCircle
                                aria-hidden="true"
                                className="size-3.5 animate-spin"
                            />
                            {t('usage_cost.scanning')}
                        </span>
                    )}
                    {summary !== null && (
                        <span className="text-xs text-muted-foreground">
                            {t('usage_cost.subtitle', {
                                from: format.day(summary.start),
                                to: format.day(summary.today),
                            })}
                        </span>
                    )}
                </div>
                <div className="flex flex-wrap gap-2">
                    <SegmentedControl
                        label={t('usage_cost.metric')}
                        value={metric}
                        options={[
                            { value: 'cost', label: t('usage_cost.cost') },
                            { value: 'tokens', label: t('usage_cost.tokens') },
                        ]}
                        onChange={setMetric}
                    />
                    <SegmentedControl
                        label={t('usage_tab.range')}
                        value={range}
                        options={RANGES.map((option) => ({
                            value: option.value,
                            label:
                                option.days === null
                                    ? t(option.label)
                                    : option.label,
                        }))}
                        onChange={setRange}
                    />
                </div>
            </header>
            {failure !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {failure}
                </p>
            )}
            {summary === null ? (
                failure === null && (
                    <p className="text-sm text-muted-foreground">
                        {t('usage_page.loading')}
                    </p>
                )
            ) : summary.processed === 0 ? (
                <p
                    role="status"
                    className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground"
                >
                    {t('usage_tab.no_usage_in_range')}
                </p>
            ) : (
                <>
                    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
                        <div className="flex flex-col gap-3">
                            <div>
                                <p
                                    className="text-3xl font-semibold tracking-tight tabular-nums"
                                    title={t('usage_cost.estimate_hint')}
                                >
                                    {metric === 'cost'
                                        ? `${format.usd(summary.cost)}*`
                                        : format.tokens(summary.processed)}
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {metric === 'cost'
                                        ? t('usage_cost.full_api_rate')
                                        : t('usage_cost.processed_tokens')}
                                </p>
                                {metric === 'cost' && isCostToYouZero && (
                                    <p className="mt-0.5 text-xs text-emerald-600 dark:text-emerald-400">
                                        {t('usage_cost.cost_to_you', {
                                            amount: format.usd(0),
                                        })}
                                    </p>
                                )}
                                {metric === 'cost' && change !== null && (
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        {t('usage_tab.change_vs_previous', {
                                            change: format.change(change),
                                            days: summary.length,
                                        })}
                                    </p>
                                )}
                            </div>
                            <ul className="flex flex-col gap-2 text-sm">
                                {summary.providers
                                    .sort((left, right) =>
                                        metric === 'cost'
                                            ? (right.cost ?? -1) -
                                              (left.cost ?? -1)
                                            : right.tokens - left.tokens,
                                    )
                                    .map((provider) => {
                                        const Icon = CLI_ICONS[provider.cli];
                                        const share =
                                            metric === 'cost'
                                                ? summary.cost === 0 ||
                                                  provider.cost === null
                                                    ? null
                                                    : provider.cost /
                                                      summary.cost
                                                : provider.tokens /
                                                  summary.processed;

                                        return (
                                            <li
                                                key={provider.cli}
                                                className="grid grid-cols-[auto_minmax(0,1fr)_auto_2.5rem] items-center gap-2"
                                            >
                                                <span className="flex items-center gap-2">
                                                    <span
                                                        aria-hidden="true"
                                                        className={cn(
                                                            'size-2 rounded-[2px]',
                                                            CLI_COLORS[
                                                                provider.cli
                                                            ].background,
                                                        )}
                                                    />
                                                    <Icon
                                                        aria-hidden="true"
                                                        className="size-3.5"
                                                    />
                                                </span>
                                                <span className="truncate">
                                                    {CLI_LABELS[provider.cli]}
                                                </span>
                                                <span className="tabular-nums">
                                                    {metric === 'cost'
                                                        ? costText(
                                                              provider,
                                                              format,
                                                          )
                                                        : format.tokens(
                                                              provider.tokens,
                                                          )}
                                                </span>
                                                <span className="text-right text-muted-foreground tabular-nums">
                                                    {share === null
                                                        ? '—'
                                                        : format.percent(share)}
                                                </span>
                                            </li>
                                        );
                                    })}
                            </ul>
                        </div>
                        <DailyChart
                            summary={summary}
                            metric={metric}
                            format={format}
                        />
                    </div>
                    <dl className="grid grid-cols-2 gap-4 border-y py-3 sm:grid-cols-3 lg:grid-cols-5">
                        <Stat
                            label={t('usage_cost.processed_tokens')}
                            value={format.tokens(summary.processed)}
                        />
                        <Stat
                            label={t('usage_cost.cached_input')}
                            value={`${format.tokens(summary.cached)} · ${format.percent(summary.input === 0 ? 0 : summary.cached / summary.input)}`}
                        />
                        <Stat
                            label={t('usage_cost.uncached_input')}
                            value={format.tokens(summary.uncached)}
                        />
                        <Stat
                            label={t('usage_cost.output')}
                            value={format.tokens(summary.output)}
                        />
                        <Stat
                            label={t('usage_cost.cache_savings')}
                            value={
                                summary.cost === 0
                                    ? format.usd(summary.savings)
                                    : `${format.usd(summary.savings)} · ${(summary.savings / summary.cost).toFixed(1)}x`
                            }
                        />
                    </dl>
                    <div className="grid gap-6 lg:grid-cols-2">
                        <ModelTable
                            summary={summary}
                            metric={metric}
                            format={format}
                        />
                        <WorkspaceTable
                            summary={summary}
                            metric={metric}
                            format={format}
                        />
                    </div>
                    <p
                        className="text-xs text-muted-foreground"
                        title={t('usage_cost.estimate_hint')}
                    >
                        {t('usage_cost.footnote')}
                        {summary.assumedTokens > 0 &&
                            ` ${t('usage_cost.assumed_note', {
                                tokens: format.tokens(summary.assumedTokens),
                            })}`}
                        {summary.unpricedTokens > 0 &&
                            ` ${t('usage_cost.unpriced_note', {
                                tokens: format.tokens(summary.unpricedTokens),
                                names: summary.providers
                                    .filter(
                                        (provider) => provider.cost === null,
                                    )
                                    .map((provider) => CLI_LABELS[provider.cli])
                                    .join(', '),
                            })}`}
                    </p>
                </>
            )}
        </section>
    );
}

const sortGroups = <Item extends Group>(items: Item[], metric: Metric) =>
    [...items].sort((left, right) =>
        metric === 'cost'
            ? (right.cost ?? -1) - (left.cost ?? -1) ||
              right.tokens - left.tokens
            : right.tokens - left.tokens,
    );

function ModelTable({
    summary,
    metric,
    format,
}: {
    summary: Summary;
    metric: Metric;
    format: Formatters;
}) {
    const isTotalAssumed = summary.models.some((model) => model.isAssumed);

    return (
        <div className="min-w-0 overflow-x-auto">
            <table className="w-full text-left text-sm">
                <caption className="sr-only">
                    {t('usage_tab.model_usage')}
                </caption>
                <thead className="text-xs text-muted-foreground">
                    <tr className="border-b">
                        <th className="py-2 font-medium">
                            {t('usage_tab.model')}
                        </th>
                        <th className="py-2 text-right font-medium">
                            {t('usage_cost.cost')}
                        </th>
                        <th className="py-2 text-right font-medium">
                            {t('usage_tab.share')}
                        </th>
                        <th className="py-2 text-right font-medium">
                            {t('usage_cost.tokens')}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {sortGroups(summary.models, metric).map((row) => (
                        <tr key={row.key}>
                            <td className="py-1.5 pr-4 whitespace-nowrap">
                                <span className="flex min-w-0 items-center gap-2">
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            'size-1.5 shrink-0 rounded-[1px]',
                                            CLI_COLORS[row.cli].background,
                                        )}
                                    />
                                    <span
                                        className="max-w-[28rem] truncate"
                                        title={`${row.model ?? ''} · ${CLI_LABELS[row.cli]}`}
                                    >
                                        {row.model ??
                                            (row.cli === 'claude' ||
                                            row.cli === 'codex'
                                                ? t(
                                                      'usage_tab.cli_default_model',
                                                  )
                                                : CLI_LABELS[
                                                      row.cli
                                                  ].toLowerCase())}
                                    </span>
                                </span>
                            </td>
                            <td className="py-1.5 pl-3 text-right whitespace-nowrap tabular-nums">
                                {costText(row, format)}
                            </td>
                            <td className="py-1.5 pl-3 text-right whitespace-nowrap text-muted-foreground tabular-nums">
                                {metric === 'cost'
                                    ? row.cost === null || summary.cost === 0
                                        ? '—'
                                        : format.percent(
                                              row.cost / summary.cost,
                                          )
                                    : format.percent(
                                          row.tokens / summary.processed,
                                      )}
                            </td>
                            <td className="py-1.5 pl-3 text-right whitespace-nowrap text-muted-foreground tabular-nums">
                                {format.tokens(row.tokens)}
                            </td>
                        </tr>
                    ))}
                </tbody>
                <tfoot>
                    <tr className="border-t font-medium">
                        <td className="py-2">{t('usage_cost.total')}</td>
                        <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                            {`${isTotalAssumed ? '~' : ''}${format.usd(summary.cost)}`}
                        </td>
                        <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                            {format.percent(1)}
                        </td>
                        <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                            {format.tokens(summary.processed)}
                        </td>
                    </tr>
                </tfoot>
            </table>
        </div>
    );
}

function WorkspaceTable({
    summary,
    metric,
    format,
}: {
    summary: Summary;
    metric: Metric;
    format: Formatters;
}) {
    const [isExpanded, setIsExpanded] = useState(false);
    const sorted = sortGroups(summary.workspaces, metric);
    const shown = isExpanded ? sorted : sorted.slice(0, WORKSPACES_SHOWN);
    const sizeOf = (row: Group) =>
        metric === 'cost' ? (row.cost ?? 0) : row.tokens;
    const largest = Math.max(Number.EPSILON, ...sorted.map(sizeOf));

    return (
        <div className="flex min-w-0 flex-col text-sm">
            <div className="flex items-center justify-between border-b py-2 text-xs font-medium text-muted-foreground">
                <span>{t('usage_cost.workspace')}</span>
                <span className="flex items-center gap-3">
                    {sorted.length > WORKSPACES_SHOWN && (
                        <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setIsExpanded((value) => !value)}
                            className="inline-flex items-center gap-1 rounded-sm whitespace-nowrap hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                            {isExpanded ? (
                                <>
                                    <ArrowLeft
                                        aria-hidden="true"
                                        className="size-3"
                                    />
                                    {t('usage_cost.top_workspaces', {
                                        count: WORKSPACES_SHOWN,
                                    })}
                                </>
                            ) : (
                                <>
                                    {t('usage_cost.all_workspaces', {
                                        count: sorted.length,
                                    })}
                                    <ArrowRight
                                        aria-hidden="true"
                                        className="size-3"
                                    />
                                </>
                            )}
                        </button>
                    )}
                    <span className="min-w-[4.5rem] text-right">
                        {t('usage_cost.cost')}
                    </span>
                </span>
            </div>
            {sorted.length === 0 ? (
                <p className="py-2 text-muted-foreground">
                    {t('usage_cost.no_workspaces')}
                </p>
            ) : (
                <ul className="flex flex-col">
                    {shown.map((row) => (
                        <li
                            key={row.name}
                            className="flex flex-col gap-1 py-1.5"
                        >
                            <span className="flex items-center justify-between gap-3">
                                <span className="truncate" title={row.name}>
                                    {row.name}
                                </span>
                                <span className="flex shrink-0 gap-3 whitespace-nowrap tabular-nums">
                                    <span className="text-muted-foreground">
                                        {format.tokens(row.tokens)}
                                    </span>
                                    <span className="min-w-[4.5rem] text-right whitespace-nowrap">
                                        {costText(row, format)}
                                    </span>
                                </span>
                            </span>
                            <span
                                aria-hidden="true"
                                className="h-0.5 rounded-full bg-muted-foreground/40"
                                style={{
                                    width: `${Math.max(1, (sizeOf(row) / largest) * 100)}%`,
                                }}
                            />
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
