import {
    CLI_COLORS,
    type Formatters,
    type Metric,
    type Summary,
} from './usage-analytics-data';

import { useMemo } from 'react';

import { t } from '@/lib/i18n';

import { cn } from '@/lib/utils';

export function SegmentedControl<Value extends string>({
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
                        'h-7 rounded-sm px-3 text-xs font-medium transition-[color,background-color,box-shadow] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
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

export const CHART_WIDTH = 720;

export const CHART_HEIGHT = 200;

export const CHART_TICKS = [0, 1 / 3, 2 / 3, 1];

export function smoothPath(points: [number, number][], move: boolean): string {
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

export function DailyChart({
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
    const { largest, bands } = useMemo(() => {
        const totals = Array.from({ length }, (_, index) =>
            providers.reduce(
                (sum, provider) =>
                    sum + (series.get(provider.cli)?.[index] ?? 0),
                0,
            ),
        );
        const peak = Math.max(metric === 'cost' ? 0.01 : 1, ...totals);
        const toPoint = (value: number, index: number): [number, number] => [
            length === 1
                ? CHART_WIDTH / 2
                : (index / (length - 1)) * CHART_WIDTH,
            CHART_HEIGHT - (value / peak) * CHART_HEIGHT,
        ];
        const lower = new Array<number>(length).fill(0);
        const stacked = [...providers]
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

                const upper = top.map(toPoint);
                const base = bottom.map(toPoint).reverse();
                const line = smoothPath(upper, true);

                return {
                    cli: provider.cli,
                    area: `${line} ${smoothPath(base, false)} Z`,
                    line,
                };
            });

        return { largest: peak, bands: stacked };
    }, [length, providers, series, metric]);
    const pointY = (value: number) =>
        CHART_HEIGHT - (value / largest) * CHART_HEIGHT;
    const valueText =
        metric === 'cost'
            ? (value: number) => format.usd(value)
            : (value: number) => format.tokens(value);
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

export function Stat({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="truncate text-xs text-muted-foreground">{label}</dt>
            <dd className="truncate text-sm font-semibold tabular-nums">
                {value}
            </dd>
        </div>
    );
}

export const SECTION_TITLE =
    'text-xs font-medium tracking-wide text-muted-foreground uppercase';
