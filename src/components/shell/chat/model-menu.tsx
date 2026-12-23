import { Brain, Check, ChevronDown, Search, Star } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLI_ICONS, CLIS, MODELS } from '@/components/shell/chat/cli-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    ide,
    type AgentCli,
    type ClaudeReasoningEffort,
    type CodexReasoningEffort,
    type AgentReasoningEffort,
} from '@/lib/ide';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const FAVORITES_KEY = 'codexis.chat.model-favorites';
const REASONING_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh'] as const;
const CLI_LABELS = new Map(CLIS.map((option) => [option.value, option.label]));
type ModelChoice = { cli: AgentCli; value: string | null; label: string };

function displayReasoningEffort(effort: AgentReasoningEffort) {
    if (effort === 'minimal') return 'low';
    if (effort === 'max') return 'xhigh';

    return effort;
}

function useModels() {
    const [models, setModels] = useState(MODELS);

    const load = useCallback((clis: AgentCli[]) => {
        for (const cli of clis) {
            ide.agentModels(cli)
                .then((listed) =>
                    setModels((current) => ({
                        ...current,
                        [cli]:
                            listed.length > 0 ||
                            cli === 'antigravity' ||
                            cli === 'ollama'
                                ? listed
                                : current[cli],
                    })),
                )
                .catch(() => undefined);
        }
    }, []);

    useEffect(() => {
        load(CLIS.map((option) => option.value));
    }, [load]);

    return { models, reloadAntigravity: () => load(['antigravity']) };
}

function readFavorites(): string[] {
    try {
        const saved = localStorage.getItem(FAVORITES_KEY);
        const parsed: unknown = saved === null ? [] : JSON.parse(saved);

        return Array.isArray(parsed)
            ? parsed.filter((item): item is string => typeof item === 'string')
            : [];
    } catch {
        return [];
    }
}

function modelKey(choice: ModelChoice) {
    return `${choice.cli}:${choice.value ?? 'default'}`;
}

function isModelSelected(
    choice: ModelChoice,
    cli: AgentCli,
    model: string | null,
) {
    return (
        choice.cli === cli &&
        (choice.value === model ||
            (model === 'default' && choice.value === null))
    );
}

export function ModelMenu({
    busy,
    cli,
    model,
    onChoose,
    codexReasoningEffort,
    onCodexReasoningEffortChange,
    claudeReasoningEffort,
    onClaudeReasoningEffortChange,
}: {
    busy: boolean;
    cli: AgentCli;
    model: string | null;
    onChoose: (cli: AgentCli, model: string | null) => void;
    codexReasoningEffort: CodexReasoningEffort;
    onCodexReasoningEffortChange: (effort: CodexReasoningEffort) => void;
    claudeReasoningEffort: ClaudeReasoningEffort;
    onClaudeReasoningEffortChange: (effort: ClaudeReasoningEffort) => void;
}) {
    const trigger = useRef<HTMLButtonElement>(null);
    const { models, reloadAntigravity } = useModels();
    const [open, setOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<AgentCli | 'favorites'>(cli);
    const [query, setQuery] = useState('');
    const [favorites, setFavorites] = useState<string[]>(readFavorites);
    const effortCli = activeTab === 'favorites' ? cli : activeTab;
    const hasReasoningEffort = effortCli === 'claude' || effortCli === 'codex';
    const reasoningEfforts: readonly AgentReasoningEffort[] =
        REASONING_EFFORT_LEVELS;
    const currentReasoningEffort =
        effortCli === 'claude' ? claudeReasoningEffort : codexReasoningEffort;
    const reasoningEffort = displayReasoningEffort(currentReasoningEffort);
    const reasoningEffortIndex = reasoningEfforts.indexOf(reasoningEffort);
    const availableClis = useMemo(
        () => CLIS.filter((option) => models[option.value].length > 0),
        [models],
    );
    const choices = useMemo<ModelChoice[]>(() => {
        const uniqueChoices = new Map<string, ModelChoice>();

        for (const option of availableClis) {
            const providerChoices = [
                {
                    cli: option.value,
                    value: null,
                    label: t('model_menu.default'),
                },
                ...models[option.value]
                    .filter((item) => item.value !== null)
                    .map((item) => ({
                        cli: option.value,
                        value: item.value,
                        label: item.label,
                    })),
            ];

            for (const choice of providerChoices) {
                const key = modelKey(choice);

                if (!uniqueChoices.has(key)) {
                    uniqueChoices.set(key, choice);
                }
            }
        }

        return [...uniqueChoices.values()];
    }, [availableClis, models]);
    const selected = choices.find((choice) =>
        isModelSelected(choice, cli, model),
    );
    const search = query.trim().toLocaleLowerCase();
    const favoriteKeys = new Set(favorites);
    const visibleChoices = choices.filter((choice) => {
        const matchesTab =
            activeTab === 'favorites'
                ? favoriteKeys.has(modelKey(choice))
                : choice.cli === activeTab;
        const providerName = CLI_LABELS.get(choice.cli) ?? '';

        return (
            matchesTab &&
            (search === '' ||
                choice.label.toLocaleLowerCase().includes(search) ||
                providerName.toLocaleLowerCase().includes(search))
        );
    });

    const toggleFavorite = (choice: ModelChoice) => {
        const key = modelKey(choice);
        setFavorites((current) => {
            const next = current.includes(key)
                ? current.filter((item) => item !== key)
                : [...current, key];

            try {
                localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
            } catch {
                // The picker remains usable when browser storage is unavailable.
            }

            return next;
        });
    };

    const choose = (choice: ModelChoice) => {
        onChoose(choice.cli, choice.value);
        setOpen(false);
    };
    const chooseReasoningEffort = (index: number) => {
        if (effortCli === 'claude') {
            const effort = REASONING_EFFORT_LEVELS[index];

            if (effort !== undefined) {
                onClaudeReasoningEffortChange(effort);
            }

            return;
        }

        if (effortCli === 'codex') {
            const effort = REASONING_EFFORT_LEVELS[index];

            if (effort !== undefined) {
                onCodexReasoningEffortChange(effort);
            }
        }
    };

    return (
        <Popover
            open={open}
            onOpenChange={(nextOpen) => {
                setOpen(nextOpen);

                if (nextOpen) {
                    const currentFavorites = readFavorites();
                    setFavorites(currentFavorites);
                    const selectedKey = `${cli}:${model === null || model === 'default' ? 'default' : model}`;
                    setActiveTab(
                        currentFavorites.includes(selectedKey)
                            ? 'favorites'
                            : cli,
                    );
                    setQuery('');
                    reloadAntigravity();
                }
            }}
        >
            <PopoverTrigger asChild>
                <Button
                    ref={trigger}
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={t('model_menu.choose_ai_and_model')}
                    className="min-w-0 gap-2 text-muted-foreground"
                >
                    {(() => {
                        const Icon = CLI_ICONS[cli];

                        return <Icon aria-hidden="true" className="size-5" />;
                    })()}
                    <span className="hidden truncate @min-[30rem]:inline">
                        {selected?.label ?? model ?? CLI_LABELS.get(cli)}
                    </span>
                    {(cli === 'codex' || cli === 'claude') && (
                        <span
                            className="hidden shrink-0 items-center gap-1 whitespace-nowrap border-l pl-2 text-xs @min-[40rem]:flex"
                            title={t('reasoning_effort.label')}
                        >
                            <Brain aria-hidden="true" className="size-3.5" />
                            {t(
                                `reasoning_effort.${displayReasoningEffort(cli === 'claude' ? claudeReasoningEffort : codexReasoningEffort)}`,
                            )}
                        </span>
                    )}
                    <ChevronDown aria-hidden="true" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                onEscapeKeyDown={() => trigger.current?.focus()}
                side="top"
                align="end"
                sideOffset={8}
                className="w-[min(22rem,calc(100vw_-_2rem))] overflow-hidden p-2"
            >
                <div className="flex h-9 min-w-0 items-center gap-2 rounded-md border border-border/80 bg-background/50 px-2 transition-shadow focus-within:ring-2 focus-within:ring-ring/40">
                    <Search
                        aria-hidden="true"
                        className="size-4 text-muted-foreground"
                    />
                    <Input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t('model_menu.search')}
                        aria-label={t('model_menu.search')}
                        className="h-8 min-w-0 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
                    />
                </div>
                <div
                    role="tablist"
                    aria-label={t('model_menu.providers')}
                    className="mt-2 flex items-center gap-1 border-b border-border/70 pb-2"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-label={t('model_menu.favorites')}
                        aria-selected={activeTab === 'favorites'}
                        title={t('model_menu.favorites')}
                        onClick={() => setActiveTab('favorites')}
                        className={cn(
                            'inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                            activeTab === 'favorites' &&
                                'bg-accent text-accent-foreground',
                        )}
                    >
                        <Star aria-hidden="true" className="size-4" />
                    </button>
                    {availableClis.map((option) => {
                        const Icon = CLI_ICONS[option.value];
                        const active = activeTab === option.value;

                        return (
                            <button
                                key={option.value}
                                type="button"
                                role="tab"
                                aria-label={option.label}
                                aria-selected={active}
                                title={option.label}
                                onClick={() => setActiveTab(option.value)}
                                className={cn(
                                    'inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                                    active &&
                                        'bg-accent text-accent-foreground',
                                )}
                            >
                                <Icon aria-hidden="true" className="size-4" />
                            </button>
                        );
                    })}
                </div>
                <div
                    role="tabpanel"
                    className="mt-1.5 max-h-48 min-h-10 overflow-y-auto overscroll-contain"
                >
                    {visibleChoices.length === 0 ? (
                        <p className="px-2 py-4 text-center text-sm text-muted-foreground">
                            {activeTab === 'favorites'
                                ? t('model_menu.no_favorites')
                                : t('model_menu.no_models')}
                        </p>
                    ) : (
                        <ul className="space-y-0.5">
                            {visibleChoices.map((choice) => {
                                const isSelected = isModelSelected(
                                    choice,
                                    cli,
                                    model,
                                );
                                const isFavorite = favoriteKeys.has(
                                    modelKey(choice),
                                );
                                const Icon = CLI_ICONS[choice.cli];

                                return (
                                    <li
                                        key={modelKey(choice)}
                                        className={cn(
                                            'flex items-center rounded-md transition-colors duration-150 hover:bg-accent focus-within:bg-accent motion-reduce:transition-none',
                                            isSelected && 'bg-accent',
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => choose(choice)}
                                            className={cn(
                                                'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-l-md px-2 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                                isSelected &&
                                                    'font-medium text-foreground',
                                            )}
                                        >
                                            {isSelected ? (
                                                <Check
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0"
                                                />
                                            ) : (
                                                <span className="size-4 shrink-0" />
                                            )}
                                            <Icon
                                                aria-hidden="true"
                                                className="size-4 shrink-0 text-muted-foreground"
                                            />
                                            <span className="truncate">
                                                {choice.label}
                                            </span>
                                            <span className="sr-only">
                                                {CLI_LABELS.get(choice.cli)}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={t(
                                                isFavorite
                                                    ? 'model_menu.remove_favorite'
                                                    : 'model_menu.add_favorite',
                                                { model: choice.label },
                                            )}
                                            aria-pressed={isFavorite}
                                            onClick={() =>
                                                toggleFavorite(choice)
                                            }
                                            className="mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors duration-150 hover:bg-background/70 hover:text-amber-500 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                        >
                                            <Star
                                                aria-hidden="true"
                                                className={cn(
                                                    'size-4',
                                                    isFavorite &&
                                                        'fill-amber-400 text-amber-500',
                                                )}
                                            />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
                {hasReasoningEffort && (
                    <fieldset
                        disabled={busy}
                        className="mt-2 border-t border-border/70 pt-2.5"
                    >
                        <legend className="px-1 text-xs font-medium text-foreground/80">
                            {t('reasoning_effort.label')}
                        </legend>
                        <div className="px-2 pt-1">
                            <input
                                type="range"
                                min={0}
                                max={reasoningEfforts.length - 1}
                                step={1}
                                value={reasoningEffortIndex}
                                aria-label={t('reasoning_effort.label')}
                                aria-valuetext={t(
                                    `reasoning_effort.${reasoningEffort}`,
                                )}
                                onChange={(event) =>
                                    chooseReasoningEffort(
                                        Number(event.currentTarget.value),
                                    )
                                }
                                className="h-5 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                            />
                        </div>
                        <div className="flex justify-between gap-1 px-0.5 pt-0.5">
                            {reasoningEfforts.map((effort, index) => (
                                <button
                                    key={effort}
                                    type="button"
                                    aria-pressed={effort === reasoningEffort}
                                    onClick={() => chooseReasoningEffort(index)}
                                    className={cn(
                                        'min-w-0 flex-1 rounded px-1 py-1 text-center text-[11px] leading-tight whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                                        effort === reasoningEffort
                                            ? 'bg-accent font-medium text-accent-foreground'
                                            : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                    )}
                                >
                                    {t(`reasoning_effort.${effort}`)}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                )}
            </PopoverContent>
        </Popover>
    );
}
