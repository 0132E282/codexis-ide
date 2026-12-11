import { useMemo } from 'react';

import type { ComponentType } from 'react';

import {
    AntigravityIcon,
    ClaudeIcon,
    CodexIcon,
    OllamaIcon,
    OpenClawIcon,
} from '@/icons';

import { useLanguage } from '@/lib/i18n';

import type { AgentCli } from '@/lib/ide';

import type { DailyUsage, SessionLogUsage } from '@/lib/ide-usage';

import {
    cacheSavingsOf,
    costOf,
    resolvePricing,
    type ModelPrice,
} from '@/lib/model-pricing';

export type Range = '7d' | '30d' | '90d' | 'all';

export type Metric = 'cost' | 'tokens';

export const RANGES: { value: Range; label: string; days: number | null }[] = [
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

export const CLI_COLORS: Record<
    AgentCli,
    { text: string; background: string }
> = {
    claude: { text: 'text-chart-1', background: 'bg-chart-1' },
    codex: { text: 'text-chart-2', background: 'bg-chart-2' },
    antigravity: { text: 'text-chart-3', background: 'bg-chart-3' },
    ollama: { text: 'text-chart-4', background: 'bg-chart-4' },
    openclaw: { text: 'text-chart-5', background: 'bg-chart-5' },
};

export const CLI_ICONS: Record<
    AgentCli,
    ComponentType<{ className?: string }>
> = {
    claude: ClaudeIcon,
    codex: CodexIcon,
    ollama: OllamaIcon,
    antigravity: AntigravityIcon,
    openclaw: OpenClawIcon,
};

export const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

export const WORKSPACES_SHOWN = 7;

export const localToday = () =>
    Math.floor(
        (Date.now() - new Date().getTimezoneOffset() * 60_000) /
            DAY_MILLISECONDS,
    );

export type UsageRow = {
    day: number;
    cli: AgentCli;
    model: string | null;
    workspace: string | null;
    input: number;
    cacheWrite: number;
    cacheRead: number;
    output: number;
    isEstimated: boolean;
};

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

export type Group = {
    tokens: number;
    cost: number | null;
    isAssumed: boolean;
};

export const emptyGroup = (): Group => ({
    tokens: 0,
    cost: null,
    isAssumed: false,
});

export const addTo = (
    group: Group,
    tokens: number,
    cost: number | null,
    isAssumed: boolean,
) => {
    group.tokens += tokens;
    group.cost = cost === null ? group.cost : (group.cost ?? 0) + cost;
    group.isAssumed = group.isAssumed || isAssumed;
};

export function summarize(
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

export type Summary = ReturnType<typeof summarize>;

export function useFormatters() {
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
        // * Not the currency style: Vietnamese would put "US$" after the digits.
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
            usd: (value: number) =>
                '$' +
                (Math.abs(value) >= 100
                    ? dollars.format(value)
                    : cents.format(value)),
            day: (day: number) => date.format(new Date(day * DAY_MILLISECONDS)),
        };
    }, [language]);
}

export type Formatters = ReturnType<typeof useFormatters>;

export const costText = (group: Group, format: Formatters) =>
    group.cost === null
        ? '—'
        : `${group.isAssumed ? '~' : ''}${format.usd(group.cost)}`;

export const sortGroups = <Item extends Group>(items: Item[], metric: Metric) =>
    [...items].sort((left, right) =>
        metric === 'cost'
            ? (right.cost ?? -1) - (left.cost ?? -1) ||
              right.tokens - left.tokens
            : right.tokens - left.tokens,
    );
