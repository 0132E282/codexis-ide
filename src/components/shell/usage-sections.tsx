import type { ChosenPlans } from '@/components/shell/usage-limits';
import { t } from '@/lib/i18n';
import { type ModelPrice } from '@/lib/model-pricing';
import { cn } from '@/lib/utils';
import { ArrowLeft, ArrowRight, LoaderCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
    DailyChart,
    SECTION_TITLE,
    SegmentedControl,
    Stat,
} from './usage-analytics-charts';
import {
    CLI_COLORS,
    CLI_ICONS,
    CLI_LABELS,
    RANGES,
    WORKSPACES_SHOWN,
    costText,
    localToday,
    sortGroups,
    summarize,
    useFormatters,
    type Formatters,
    type Group,
    type Metric,
    type Range,
    type Summary,
    type UsageRow,
} from './usage-analytics-data';

export function TokenAnalytics({
    rows,
    failure,
    isScanning,
    prices,
    plans,
}: {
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
    const sortedProviders = useMemo(
        () =>
            summary === null
                ? []
                : [...summary.providers].sort((left, right) =>
                      metric === 'cost'
                          ? (right.cost ?? -1) - (left.cost ?? -1)
                          : right.tokens - left.tokens,
                  ),
        [summary, metric],
    );
    const change =
        summary === null ||
        summary.previousCost === null ||
        summary.previousCost === 0
            ? null
            : (summary.cost - summary.previousCost) / summary.previousCost;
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
                                className="size-3.5 animate-spin motion-reduce:animate-none"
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
                                {sortedProviders.map((provider) => {
                                    const Icon = CLI_ICONS[provider.cli];
                                    const share =
                                        metric === 'cost'
                                            ? summary.cost === 0 ||
                                              provider.cost === null
                                                ? null
                                                : provider.cost / summary.cost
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
                                                        CLI_COLORS[provider.cli]
                                                            .background,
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
                                                    ? costText(provider, format)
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
                                names: sortedProviders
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

export function ModelTable({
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

export function WorkspaceTable({
    summary,
    metric,
    format,
}: {
    summary: Summary;
    metric: Metric;
    format: Formatters;
}) {
    const [isExpanded, setIsExpanded] = useState(false);
    const sorted = useMemo(
        () => sortGroups(summary.workspaces, metric),
        [summary.workspaces, metric],
    );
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
                            className="inline-flex items-center gap-1 rounded-sm whitespace-nowrap transition-colors duration-150 hover:text-foreground motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
                                className="h-0.5 rounded-full bg-muted-foreground/40 transition-[width] duration-300 ease-out motion-reduce:transition-none"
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

export { CLI_LABELS, buildUsageRows } from './usage-analytics-data';
export type { UsageRow } from './usage-analytics-data';

export {
    CHART_HEIGHT,
    CHART_TICKS,
    CHART_WIDTH,
    DailyChart,
    SECTION_TITLE,
    SegmentedControl,
    Stat,
    smoothPath,
} from './usage-analytics-charts';
