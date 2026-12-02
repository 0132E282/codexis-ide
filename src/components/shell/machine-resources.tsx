import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/ide';
import {
    ideUsage,
    type ChildProcessUsage,
    type MachineResourcesSnapshot,
} from '@/lib/ide-usage';
import { t, useLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const POLL_MILLISECONDS = 2000;
/** Five minutes of samples at one every two seconds. */
const HISTORY_LENGTH = 150;
const SPARK_WIDTH = 300;
const SPARK_HEIGHT = 60;

type SortKey = 'memory' | 'cpu';

type Sample = { cpu: number; memory: number };

const SECTION_TITLE =
    'text-xs font-medium tracking-wide text-muted-foreground uppercase';

function useByteFormat() {
    const language = useLanguage();

    return useMemo(() => {
        const number = new Intl.NumberFormat(language, {
            maximumFractionDigits: 1,
        });

        return (bytes: number): string => {
            const units = ['B', 'KB', 'MB', 'GB', 'TB'];
            let size = bytes;
            let unit = 0;

            while (size >= 1024 && unit < units.length - 1) {
                size /= 1024;
                unit += 1;
            }

            return `${number.format(size)} ${units[unit]}`;
        };
    }, [language]);
}

const percentText = (value: number) => `${value.toFixed(1)}%`;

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

/** Area sparkline of the last five minutes, scaled to its own largest value. */
function Sparkline({
    title,
    current,
    values,
}: {
    title: string;
    current: string;
    values: number[];
}) {
    const largest = Math.max(Number.EPSILON, ...values);
    const step = SPARK_WIDTH / (HISTORY_LENGTH - 1);
    // * The newest sample sits at the right edge; a short history starts part way in.
    const offset = (HISTORY_LENGTH - values.length) * step;
    const points = values.map(
        (value, index) =>
            `${offset + index * step},${SPARK_HEIGHT - (value / largest) * (SPARK_HEIGHT - 4)}`,
    );
    const line = points.length === 0 ? '' : `M${points.join(' L')}`;
    const area =
        points.length === 0
            ? ''
            : `${line} L${SPARK_WIDTH},${SPARK_HEIGHT} L${offset},${SPARK_HEIGHT} Z`;

    return (
        <figure className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card/40 px-4 py-3">
            <figcaption className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{title}</span>
                <span className="font-semibold tabular-nums">{current}</span>
            </figcaption>
            <svg
                role="img"
                aria-label={`${title}: ${current}`}
                viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
                preserveAspectRatio="none"
                className="h-16 w-full text-chart-1"
            >
                <path d={area} fill="currentColor" fillOpacity={0.18} />
                <path
                    d={line}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                />
            </svg>
        </figure>
    );
}

type ProcessRow = {
    key: string;
    name: string;
    detail: string | null;
    depth: number;
    cpu: number | null;
    memory: number | null;
    isTotal: boolean;
};

/** Children under their parents, siblings ordered by the chosen key. */
function orderChildren(
    rootPid: number,
    children: ChildProcessUsage[],
    sortKey: SortKey,
): { process: ChildProcessUsage; depth: number }[] {
    const byParent = new Map<number, ChildProcessUsage[]>();
    const known = new Set(children.map((child) => child.pid));

    for (const child of children) {
        // * A child whose parent is not listed is shown at the top level.
        const parent = known.has(child.parentPid) ? child.parentPid : rootPid;
        const list = byParent.get(parent) ?? [];

        list.push(child);
        byParent.set(parent, list);
    }

    const ordered: { process: ChildProcessUsage; depth: number }[] = [];
    const visit = (pid: number, depth: number) => {
        const list = [...(byParent.get(pid) ?? [])].sort((left, right) =>
            sortKey === 'memory'
                ? right.memoryBytes - left.memoryBytes
                : right.cpuPercent - left.cpuPercent,
        );

        for (const process of list) {
            ordered.push({ process, depth });
            visit(process.pid, depth + 1);
        }
    };

    visit(rootPid, 1);

    return ordered;
}

/**
 * Live CPU and memory of this machine and of the Codexis IDE with the processes it started, read every 2 s while the tab is shown.
 * Polling pauses while the window is hidden; the five-minute history lives only in this view.
 */
export function MachineResources() {
    const [snapshot, setSnapshot] = useState<MachineResourcesSnapshot | null>(
        null,
    );
    const [failure, setFailure] = useState<string | null>(null);
    const [history, setHistory] = useState<Sample[]>([]);
    const [sortKey, setSortKey] = useState<SortKey>('memory');
    const [isVisible, setIsVisible] = useState(
        () => document.visibilityState === 'visible',
    );
    const isReading = useRef(false);
    const formatBytes = useByteFormat();

    const read = useCallback(() => {
        // * A slow read is not stacked with the next tick.
        if (isReading.current) {
            return;
        }

        isReading.current = true;
        ideUsage
            .machineResources()
            .then((next) => {
                const childCpu = next.childProcesses.reduce(
                    (sum, child) => sum + child.cpuPercent,
                    0,
                );
                const childMemory = next.childProcesses.reduce(
                    (sum, child) => sum + child.memoryBytes,
                    0,
                );

                setSnapshot(next);
                setFailure(null);
                setHistory((current) =>
                    [
                        ...current,
                        {
                            cpu: (next.processCpuPercent ?? 0) + childCpu,
                            memory:
                                (next.processMemoryBytes ?? 0) + childMemory,
                        },
                    ].slice(-HISTORY_LENGTH),
                );
            })
            .catch((caught: unknown) => setFailure(errorText(caught)))
            .finally(() => {
                isReading.current = false;
            });
    }, []);

    useEffect(() => {
        const onVisibility = () =>
            setIsVisible(document.visibilityState === 'visible');

        document.addEventListener('visibilitychange', onVisibility);

        return () =>
            document.removeEventListener('visibilitychange', onVisibility);
    }, []);

    useEffect(() => {
        if (!isVisible) {
            return;
        }

        read();
        const interval = window.setInterval(read, POLL_MILLISECONDS);

        return () => window.clearInterval(interval);
    }, [isVisible, read]);

    const children = snapshot?.childProcesses ?? [];
    const appCpu = snapshot?.processCpuPercent ?? null;
    const appMemory = snapshot?.processMemoryBytes ?? null;
    const totalCpu =
        appCpu === null
            ? null
            : appCpu +
              children.reduce((sum, child) => sum + child.cpuPercent, 0);
    const totalMemory =
        appMemory === null
            ? null
            : appMemory +
              children.reduce((sum, child) => sum + child.memoryBytes, 0);
    const rows = useMemo((): ProcessRow[] => {
        if (snapshot === null) {
            return [];
        }

        const rootPid = -1;
        const ordered = orderChildren(
            rootPid,
            snapshot.childProcesses.map((child) => ({
                ...child,
                // * The IDE's direct children hang from the synthetic root.
                parentPid: snapshot.childProcesses.some(
                    (other) => other.pid === child.parentPid,
                )
                    ? child.parentPid
                    : rootPid,
            })),
            sortKey,
        );

        return [
            {
                key: 'total',
                name: t('machine_resources.codexis_app'),
                detail: null,
                depth: 0,
                cpu: totalCpu,
                memory: totalMemory,
                isTotal: true,
            },
            {
                key: 'main',
                name: t('machine_resources.main_process'),
                detail: null,
                depth: 1,
                cpu: appCpu,
                memory: appMemory,
                isTotal: false,
            },
            ...ordered.map(({ process, depth }) => ({
                key: String(process.pid),
                name: process.name,
                detail: `PID ${process.pid}`,
                depth,
                cpu: process.cpuPercent,
                memory: process.memoryBytes,
                isTotal: false,
            })),
        ];
    }, [snapshot, sortKey, totalCpu, totalMemory, appCpu, appMemory]);

    if (snapshot === null) {
        return failure === null ? (
            <p className="text-sm text-muted-foreground">
                {t('usage_page.loading_resources')}
            </p>
        ) : (
            <p role="alert" className="text-sm text-destructive">
                {failure}
            </p>
        );
    }

    const used = snapshot.usedMemoryBytes;
    const total = Math.max(1, snapshot.totalMemoryBytes);
    const codexisMemory = Math.min(totalMemory ?? 0, used);
    const otherMemory = Math.max(0, used - codexisMemory);
    const freeMemory = Math.max(0, total - used);
    const segments = [
        {
            key: 'codexis',
            label: t('machine_resources.codexis'),
            bytes: codexisMemory,
            className: 'bg-chart-1',
        },
        {
            key: 'other',
            label: t('machine_resources.other_apps'),
            bytes: otherMemory,
            className: 'bg-muted-foreground/50',
        },
        {
            key: 'free',
            label: t('machine_resources.free'),
            bytes: freeMemory,
            className: 'bg-muted',
        },
    ];
    const largestRow = Math.max(
        Number.EPSILON,
        ...rows.map((row) =>
            sortKey === 'memory' ? (row.memory ?? 0) : (row.cpu ?? 0),
        ),
    );

    return (
        <section
            aria-label={t('usage_page.machine_resources')}
            className="flex flex-col gap-5"
        >
            <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full bg-emerald-500"
                    />
                    {isVisible
                        ? t('usage_page.live_local')
                        : t('machine_resources.paused')}
                </span>
                <div className="flex items-center gap-2">
                    <div
                        role="radiogroup"
                        aria-label={t('machine_resources.sort_by')}
                        className="flex rounded-md bg-muted/60 p-0.5"
                    >
                        {(['memory', 'cpu'] as const).map((key) => (
                            <button
                                key={key}
                                type="button"
                                role="radio"
                                aria-checked={sortKey === key}
                                onClick={() => setSortKey(key)}
                                className={cn(
                                    'h-7 rounded-sm px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                    sortKey === key
                                        ? 'bg-background text-foreground shadow-xs'
                                        : 'text-muted-foreground hover:text-foreground',
                                )}
                            >
                                {key === 'memory'
                                    ? t('usage_page.memory')
                                    : t('usage_page.cpu')}
                            </button>
                        ))}
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('usage_page.refresh')}
                        title={t('usage_page.refresh')}
                        onClick={read}
                    >
                        <RefreshCw aria-hidden="true" />
                    </Button>
                </div>
            </div>
            {failure !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {failure}
                </p>
            )}
            <dl className="grid grid-cols-2 gap-4 border-y py-3 sm:grid-cols-3 xl:grid-cols-6">
                <Stat
                    label={t('machine_resources.codexis_cpu')}
                    value={totalCpu === null ? '—' : percentText(totalCpu)}
                />
                <Stat
                    label={t('machine_resources.codexis_memory')}
                    value={
                        totalMemory === null ? '—' : formatBytes(totalMemory)
                    }
                />
                <Stat
                    label={t('machine_resources.ram_share')}
                    value={
                        totalMemory === null
                            ? '—'
                            : percentText((totalMemory / total) * 100)
                    }
                />
                <Stat
                    label={t('usage_page.system_memory')}
                    value={`${formatBytes(used)} / ${formatBytes(total)} · ${Math.round((used / total) * 100)}%`}
                />
                <Stat
                    label={t('usage_page.cpu_cores')}
                    value={String(snapshot.cpuCores)}
                />
                <Stat
                    label={t('machine_resources.load')}
                    value={
                        snapshot.loadAverage1m === null
                            ? '—'
                            : snapshot.loadAverage1m.toFixed(2)
                    }
                />
            </dl>
            <div className="flex flex-col gap-2">
                <div
                    role="img"
                    aria-label={segments
                        .map(
                            (segment) =>
                                `${segment.label} ${formatBytes(segment.bytes)}`,
                        )
                        .join(', ')}
                    className="flex h-2 overflow-hidden rounded-full bg-muted"
                >
                    {segments.map((segment) => (
                        <span
                            key={segment.key}
                            className={segment.className}
                            style={{
                                width: `${(segment.bytes / total) * 100}%`,
                            }}
                        />
                    ))}
                </div>
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                    {segments.map((segment) => (
                        <li
                            key={segment.key}
                            className="inline-flex items-center gap-1.5"
                        >
                            <span
                                aria-hidden="true"
                                className={cn(
                                    'size-2 rounded-[2px]',
                                    segment.className,
                                )}
                            />
                            {segment.label}
                            <span className="text-foreground tabular-nums">
                                {formatBytes(segment.bytes)}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
                <Sparkline
                    title={t('machine_resources.cpu_history')}
                    current={totalCpu === null ? '—' : percentText(totalCpu)}
                    values={history.map((sample) => sample.cpu)}
                />
                <Sparkline
                    title={t('machine_resources.memory_history')}
                    current={
                        totalMemory === null ? '—' : formatBytes(totalMemory)
                    }
                    values={history.map((sample) => sample.memory)}
                />
            </div>
            <div className="flex flex-col gap-2">
                <h3 className={SECTION_TITLE}>
                    {t('machine_resources.processes')}
                </h3>
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[32rem] text-left text-sm">
                        <thead className="text-xs text-muted-foreground">
                            <tr className="border-b">
                                <th className="py-2 font-medium">
                                    {t('usage_page.process')}
                                </th>
                                <th className="w-20 py-2 text-right font-medium">
                                    {t('usage_page.cpu')}
                                </th>
                                <th className="w-24 py-2 text-right font-medium">
                                    {t('usage_page.memory')}
                                </th>
                                <th className="w-[30%] py-2 pl-4 font-medium">
                                    <span className="sr-only">
                                        {t('machine_resources.share')}
                                    </span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const size =
                                    sortKey === 'memory'
                                        ? (row.memory ?? 0)
                                        : (row.cpu ?? 0);

                                return (
                                    <tr
                                        key={row.key}
                                        className={cn(
                                            row.isTotal && 'font-medium',
                                        )}
                                    >
                                        <td className="py-1.5">
                                            <span
                                                className="flex min-w-0 items-baseline gap-2"
                                                style={{
                                                    paddingLeft: `${row.depth * 1}rem`,
                                                }}
                                            >
                                                <span className="truncate">
                                                    {row.name}
                                                </span>
                                                {row.detail !== null && (
                                                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                                        {row.detail}
                                                    </span>
                                                )}
                                            </span>
                                        </td>
                                        <td className="py-1.5 text-right whitespace-nowrap tabular-nums">
                                            {row.cpu === null
                                                ? '—'
                                                : percentText(row.cpu)}
                                        </td>
                                        <td className="py-1.5 text-right whitespace-nowrap tabular-nums">
                                            {row.memory === null
                                                ? '—'
                                                : formatBytes(row.memory)}
                                        </td>
                                        <td className="py-1.5 pl-4">
                                            <span
                                                aria-hidden="true"
                                                className="block h-1 rounded-full bg-muted-foreground/40"
                                                style={{
                                                    width: `${Math.max(1, (size / largestRow) * 100)}%`,
                                                }}
                                            />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                {children.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                        {t('machine_resources.no_child_processes')}
                    </p>
                )}
            </div>
        </section>
    );
}
