import { FileJson, FileText, Play, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/components/form';
import { PlanDetail } from '@/components/shell/plan-detail';
import {
    BAR_STYLE,
    continuePrompt,
    STATUS_STYLE,
    STATUS_TEXT,
} from '@/components/shell/plan-status';
import { Button } from '@/components/ui/button';
import { t, translateError } from '@/lib/i18n';
import { errorText, ide, onPlansChanged } from '@/lib/ide';
import type { PlanDoc, PlanDocStatus, PlanDocsList } from '@/lib/ide';
import { cn } from '@/lib/utils';

type PlanFilter = 'all' | 'draft' | 'in_progress' | 'review' | 'done';

const FILTER_KEY = 'ide.plans.filter';

const FILTERS: { id: PlanFilter; label: string }[] = [
    { id: 'all', label: 'plans.filter_all' },
    { id: 'draft', label: 'plans.filter_draft' },
    { id: 'in_progress', label: 'plans.filter_in_progress' },
    { id: 'review', label: 'plans.filter_review' },
    { id: 'done', label: 'plans.filter_done' },
];

const FILTER_STATUSES: Record<PlanFilter, PlanDocStatus[] | null> = {
    all: null,
    draft: ['draft', 'todo'],
    in_progress: ['in_progress', 'partial'],
    review: ['review'],
    done: ['done'],
};

const DROP_STATUS: Partial<Record<PlanFilter, string>> = {
    draft: 'draft',
    in_progress: 'in_progress',
    review: 'review',
    done: 'done',
};

function readFilter(): PlanFilter {
    try {
        const stored = localStorage.getItem(FILTER_KEY);

        return FILTERS.some((filter) => filter.id === stored)
            ? (stored as PlanFilter)
            : 'done';
    } catch {
        return 'done';
    }
}

function saveFilter(filter: PlanFilter) {
    try {
        localStorage.setItem(FILTER_KEY, filter);
    } catch {
        // * Without storage the choice lasts until the pane closes.
    }
}

type Load =
    | { state: 'loading' }
    | { state: 'done'; value: PlanDocsList }
    | { state: 'failed'; message: string };

function formatDate(plan: PlanDoc): string {
    return (
        plan.createdAt ??
        (plan.modifiedAt > 0
            ? new Date(plan.modifiedAt * 1000).toLocaleDateString()
            : '')
    );
}

function PlanCard({
    plan,
    onOpen,
    onContinue,
    onDragChange,
    isWorking,
}: {
    plan: PlanDoc;
    onDragChange: (path: string | null) => void;
    isWorking: boolean;
    onOpen: (path: string) => void;
    onContinue: (plan: PlanDoc) => void;
}) {
    const percent =
        plan.tasksTotal > 0
            ? Math.round((plan.tasksDone / plan.tasksTotal) * 100)
            : 0;
    const FormatIcon = plan.format === 'json' ? FileJson : FileText;

    return (
        <li
            draggable
            onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', plan.path);
                event.dataTransfer.effectAllowed = 'move';
                onDragChange(plan.path);
            }}
            onDragEnd={() => onDragChange(null)}
            className="flex h-full cursor-grab flex-col rounded-lg border bg-card text-card-foreground shadow-xs transition-colors duration-150 hover:bg-accent/40 active:cursor-grabbing motion-reduce:transition-none"
        >
            <button
                type="button"
                data-testid="plan-card"
                onClick={() => onOpen(plan.path)}
                className="flex w-full flex-1 flex-col gap-2 rounded-lg p-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
                <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 font-medium break-words">
                        {plan.title}
                    </span>
                    <span
                        className={cn(
                            'shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium',
                            STATUS_STYLE[
                                isWorking ? 'in_progress' : plan.status
                            ],
                        )}
                    >
                        {isWorking ? (
                            <span className="flex items-center gap-1.5">
                                {t('plans.status_in_progress')}
                                <span
                                    aria-hidden="true"
                                    className="flex items-center gap-0.5"
                                >
                                    {[0, 150, 300].map((delay) => (
                                        <span
                                            key={delay}
                                            style={{
                                                animationDelay: `${delay}ms`,
                                            }}
                                            className="size-1 animate-bounce rounded-full bg-current motion-reduce:animate-none"
                                        />
                                    ))}
                                </span>
                            </span>
                        ) : (
                            t(STATUS_TEXT[plan.status])
                        )}
                    </span>
                </span>
                {plan.description !== '' && (
                    <span className="line-clamp-3 text-xs text-muted-foreground">
                        {plan.description}
                    </span>
                )}
                {plan.tags.length > 0 && (
                    <span className="flex flex-wrap gap-1">
                        {plan.tags.map((tag) => (
                            <span
                                key={tag}
                                className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                            >
                                {tag}
                            </span>
                        ))}
                    </span>
                )}
                <span className="mt-auto flex flex-col gap-1 pt-1">
                    <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>
                            {plan.tasksTotal > 0
                                ? t('plans.progress', {
                                      done: plan.tasksDone,
                                      total: plan.tasksTotal,
                                  })
                                : t('plans.no_tasks')}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <span
                                title={
                                    plan.hasMarkdown
                                        ? t('plans.also_markdown')
                                        : undefined
                                }
                                className="flex items-center gap-1 rounded border px-1 py-px font-medium uppercase"
                            >
                                <FormatIcon
                                    aria-hidden="true"
                                    className="size-3"
                                />
                                {plan.format}
                                {plan.hasMarkdown && '+MD'}
                            </span>
                            {formatDate(plan)}
                        </span>
                    </span>
                    <span
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={percent}
                        className="h-1.5 overflow-hidden rounded-full bg-muted"
                    >
                        <span
                            className={cn(
                                'block h-full rounded-full',
                                BAR_STYLE[plan.status],
                            )}
                            style={{ width: `${percent}%` }}
                        />
                    </span>
                </span>
            </button>
            {!isWorking && (
                <div className="flex px-3 pb-3">
                    <Button
                        type="button"
                        size="xs"
                        data-testid="plan-continue"
                        disabled={
                            plan.tasksTotal === 0 ||
                            plan.tasksDone >= plan.tasksTotal
                        }
                        onClick={() => onContinue(plan)}
                        className="ml-auto"
                    >
                        <Play aria-hidden="true" />
                        {t(
                            plan.tasksDone > 0
                                ? 'plans.continue'
                                : 'plans.do_tasks',
                        )}
                    </Button>
                </div>
            )}
        </li>
    );
}

export function PlansPane({
    root,
    onOpenFile,
    onSendPrompt,
    runningPrompts,
}: {
    root: string | undefined;
    onOpenFile: (path: string) => void;
    onSendPrompt: (text: string) => void;
    runningPrompts: string[];
}) {
    const [load, setLoad] = useState<Load>({ state: 'loading' });
    const [filter, setFilter] = useState<PlanFilter>(readFilter);
    const [search, setSearch] = useState('');
    const [dragging, setDragging] = useState<string | null>(null);
    const [dropOver, setDropOver] = useState<PlanFilter | null>(null);
    const [selected, setSelected] = useState<string | null>(null);

    const [reload, setReload] = useState(0);

    useEffect(() => {
        let isCurrent = true;

        ide.planDocsList(root)
            .then((value) => {
                if (isCurrent) {
                    setLoad({ state: 'done', value });
                }
            })
            .catch((error: unknown) => {
                if (isCurrent) {
                    setLoad({
                        state: 'failed',
                        message:
                            typeof error === 'string'
                                ? error
                                : t('common.something_went_wrong'),
                    });
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [root, reload]);

    const listedRoot = useRef('');
    const loadedRoot = load.state === 'done' ? load.value.root : '';

    useEffect(() => {
        listedRoot.current = loadedRoot;
    }, [loadedRoot]);

    useEffect(() => {
        let isActive = true;
        let stop: (() => void) | undefined;

        void onPlansChanged((changedRoot) => {
            if (
                listedRoot.current === '' ||
                changedRoot === listedRoot.current
            ) {
                setReload((count) => count + 1);
            }
        }).then((unlisten) => {
            if (isActive) {
                stop = unlisten;
            } else {
                unlisten();
            }
        });

        return () => {
            isActive = false;
            stop?.();
        };
    }, []);

    const refresh = () => {
        setLoad({ state: 'loading' });
        setReload((count) => count + 1);
    };

    const continuePlan = (plan: PlanDoc) =>
        void ide
            .planDocRead(plan.path, root)
            .then((detail) => {
                const prompt = continuePrompt(plan.path, detail.tasks);

                if (prompt !== null) {
                    onSendPrompt(prompt);
                }
            })
            .catch((error: unknown) => console.error(errorText(error)));

    const dropPlan = (path: string, filterId: PlanFilter) => {
        const status = DROP_STATUS[filterId];

        setDragging(null);
        setDropOver(null);

        if (status === undefined) {
            return;
        }

        // * Reload as well, in case the folder watcher is not running.
        void ide
            .planDocSetStatus(path, status, root)
            .then(() => setReload((count) => count + 1))
            .catch((error: unknown) =>
                toast.error(translateError(errorText(error))),
            );
    };

    const chooseFilter = (next: PlanFilter) => {
        setFilter(next);
        saveFilter(next);
    };

    const plans = useMemo(
        () => (load.state === 'done' ? load.value.plans : []),
        [load],
    );
    const visible = useMemo(() => {
        const statuses = FILTER_STATUSES[filter];
        const query = search.trim().toLowerCase();

        return plans.filter(
            (plan) =>
                (statuses === null || statuses.includes(plan.status)) &&
                (query === '' ||
                    plan.title.toLowerCase().includes(query) ||
                    plan.tags.some((tag) => tag.toLowerCase().includes(query))),
        );
    }, [plans, filter, search]);

    let body;

    if (load.state === 'loading' && plans.length === 0) {
        body = t('plans.loading');
    } else if (load.state === 'failed') {
        body = t('plans.error', { message: load.message });
    } else if (plans.length === 0) {
        body = (
            <span className="flex flex-col gap-1">
                {t('plans.empty')}
                {load.state === 'done' && load.value.root !== '' && (
                    <span className="text-[11px] break-all">
                        {t('plans.empty_in', { root: load.value.root })}
                    </span>
                )}
            </span>
        );
    } else if (visible.length === 0) {
        body = (
            <span className="flex flex-col items-center gap-2">
                {search.trim() !== ''
                    ? t('plans.no_match')
                    : t('plans.empty_filter')}
                {filter !== 'all' && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => chooseFilter('all')}
                    >
                        {t('plans.show_all')}
                    </Button>
                )}
            </span>
        );
    } else {
        body = null;
    }

    if (selected !== null) {
        return (
            <PlanDetail
                root={root}
                path={selected}
                onBack={() => setSelected(null)}
                onOpenFile={onOpenFile}
                onSendPrompt={onSendPrompt}
            />
        );
    }

    return (
        <div className="flex h-full min-h-0 animate-in flex-col duration-150 ease-out fade-in motion-reduce:animate-none">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-sidebar/40 px-3 py-2">
                <div
                    role="group"
                    aria-label={t('plans.filter_label')}
                    className="flex items-center gap-1"
                >
                    {FILTERS.map((item) => {
                        const isTarget =
                            dragging !== null &&
                            DROP_STATUS[item.id] !== undefined;

                        return (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={filter === item.id}
                                onClick={() => chooseFilter(item.id)}
                                onDragOver={
                                    isTarget
                                        ? (event) => {
                                              event.preventDefault();
                                              event.dataTransfer.dropEffect =
                                                  'move';
                                          }
                                        : undefined
                                }
                                onDragEnter={
                                    isTarget
                                        ? () => setDropOver(item.id)
                                        : undefined
                                }
                                onDragLeave={
                                    isTarget
                                        ? () =>
                                              setDropOver((current) =>
                                                  current === item.id
                                                      ? null
                                                      : current,
                                              )
                                        : undefined
                                }
                                onDrop={
                                    isTarget
                                        ? (event) => {
                                              event.preventDefault();
                                              dropPlan(dragging, item.id);
                                          }
                                        : undefined
                                }
                                className={cn(
                                    'rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                                    filter === item.id &&
                                        'bg-accent font-medium text-accent-foreground',
                                    isTarget && 'ring-1 ring-ring/50',
                                    isTarget &&
                                        dropOver === item.id &&
                                        'bg-primary/20 text-foreground ring-2 ring-primary',
                                )}
                            >
                                {t(item.label)}
                            </button>
                        );
                    })}
                </div>
                <Field
                    name="plans-search"
                    className="ml-auto w-56 min-w-0"
                    value={search}
                    placeholder={t('plans.search')}
                    aria-label={t('plans.search')}
                    autoComplete="off"
                    onChange={(event) => setSearch(event.target.value)}
                />
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('plans.refresh')}
                    title={t('plans.refresh')}
                    disabled={load.state === 'loading'}
                    onClick={refresh}
                    className="text-muted-foreground"
                >
                    <RefreshCw
                        aria-hidden="true"
                        className={cn(
                            'size-4',
                            load.state === 'loading' &&
                                'animate-spin motion-reduce:animate-none',
                        )}
                    />
                </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {body !== null ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                        {body}
                    </p>
                ) : (
                    <ul className="grid grid-cols-[repeat(auto-fit,minmax(max(16rem,calc((100%-2.25rem)/4)),1fr))] gap-3">
                        {visible.map((plan) => (
                            <PlanCard
                                key={plan.id}
                                plan={plan}
                                onOpen={setSelected}
                                onContinue={continuePlan}
                                onDragChange={setDragging}
                                isWorking={runningPrompts.some((prompt) =>
                                    prompt.includes(plan.path),
                                )}
                            />
                        ))}
                    </ul>
                )}
                {load.state === 'done' &&
                    (load.value.skipped > 0 || load.value.truncated) && (
                        <p className="pt-3 text-center text-[11px] text-muted-foreground">
                            {load.value.truncated && t('plans.truncated')}{' '}
                            {load.value.skipped > 0 &&
                                t('plans.skipped', {
                                    count: load.value.skipped,
                                })}
                        </p>
                    )}
            </div>
        </div>
    );
}
