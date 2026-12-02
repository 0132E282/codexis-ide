import { Check, Search, Star } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CLI_ICONS, CLIS, MODELS } from '@/components/shell/chat/cli-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { ide, type AgentCli } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const FAVORITES_KEY = 'codexis.chat.model-favorites';
type ModelChoice = { cli: AgentCli; value: string | null; label: string };

/** The models each AI offers: fixed choices until a CLI reports its account's available models. */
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

/** Compact provider and model picker, shown above the message composer. */
export function ModelMenu({
    busy,
    cli,
    model,
    onChoose,
}: {
    busy: boolean;
    cli: AgentCli;
    /** Model of the chosen CLI (null: that CLI's default). */
    model: string | null;
    onChoose: (cli: AgentCli, model: string | null) => void;
}) {
    const { models, reloadAntigravity } = useModels();
    const [open, setOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<AgentCli | 'favorites'>(cli);
    const [query, setQuery] = useState('');
    const [favorites, setFavorites] = useState<string[]>(readFavorites);
    const availableClis = CLIS.filter(
        (option) => models[option.value].length > 0,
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
    const visibleChoices = choices.filter((choice) => {
        const matchesTab =
            activeTab === 'favorites'
                ? favorites.includes(modelKey(choice))
                : choice.cli === activeTab;
        const providerName =
            CLIS.find((option) => option.value === choice.cli)?.label ?? '';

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

    return (
        <Popover
            open={open}
            onOpenChange={(nextOpen) => {
                setOpen(nextOpen);

                if (nextOpen) {
                    setActiveTab(cli);
                    setQuery('');
                    reloadAntigravity();
                }
            }}
        >
            <PopoverTrigger asChild>
                <Button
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
                    <span className="truncate">
                        {selected?.label ??
                            model ??
                            CLIS.find((item) => item.value === cli)?.label}
                    </span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                side="top"
                align="end"
                sideOffset={8}
                className="w-[min(20rem,calc(100vw_-_2rem))] p-1.5"
            >
                <div className="flex items-center gap-2 rounded-md border px-2">
                    <Search
                        aria-hidden="true"
                        className="size-4 text-muted-foreground"
                    />
                    <Input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t('model_menu.search')}
                        aria-label={t('model_menu.search')}
                        className="h-8 border-0 px-0 shadow-none focus-visible:ring-0"
                    />
                </div>
                <div
                    role="tablist"
                    aria-label={t('model_menu.providers')}
                    className="mt-1.5 flex items-center gap-0.5 border-b pb-1.5"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-label={t('model_menu.favorites')}
                        aria-selected={activeTab === 'favorites'}
                        title={t('model_menu.favorites')}
                        onClick={() => setActiveTab('favorites')}
                        className={cn(
                            'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                            activeTab === 'favorites' &&
                                'bg-accent text-foreground',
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
                                    'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                    active && 'bg-accent text-foreground',
                                )}
                            >
                                <Icon aria-hidden="true" className="size-4" />
                            </button>
                        );
                    })}
                </div>
                <div
                    role="tabpanel"
                    className="mt-1 max-h-48 min-h-10 overflow-y-auto"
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
                                const isFavorite = favorites.includes(
                                    modelKey(choice),
                                );
                                const Icon = CLI_ICONS[choice.cli];

                                return (
                                    <li
                                        key={modelKey(choice)}
                                        className="flex items-center rounded-md hover:bg-accent focus-within:bg-accent"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => choose(choice)}
                                            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-l-md px-2 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
                                                {
                                                    CLIS.find(
                                                        (item) =>
                                                            item.value ===
                                                            choice.cli,
                                                    )?.label
                                                }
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
                                            className="mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-amber-500 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
            </PopoverContent>
        </Popover>
    );
}
