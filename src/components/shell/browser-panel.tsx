import {
    ArrowLeft,
    Copy,
    ExternalLink,
    Globe,
    Maximize2,
    Minimize2,
    Plus,
    RotateCw,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useNativeWebview } from '@/hooks/use-native-webview';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { t } from '@/lib/i18n';
import { errorText, ide, onBrowserPage } from '@/lib/ide';
import { cn } from '@/lib/utils';

const URL_STORAGE_KEY = 'ide.browser.url';
const TABS_STORAGE_KEY = 'ide.browser.tabs';
const WIDTH_STORAGE_KEY = 'ide.width.browser';
const DEFAULT_WIDTH = 480;
const MIN_WIDTH = 300;
const ROOM_FOR_APP = 520;
const POLL_MILLISECONDS = 1000;

const maxWidth = () => Math.max(MIN_WIDTH, window.innerWidth - ROOM_FOR_APP);

function readUrl() {
    try {
        return localStorage.getItem(URL_STORAGE_KEY) ?? '';
    } catch {
        return '';
    }
}

type BrowserTab = { id: string; url: string };

const createTab = (url = ''): BrowserTab => ({
    id: crypto.randomUUID(),
    url,
});

function parseStoredTabs(): BrowserTab[] {
    try {
        const parsed: unknown = JSON.parse(
            localStorage.getItem(TABS_STORAGE_KEY) ?? '[]',
        );

        return Array.isArray(parsed)
            ? parsed.filter(
                  (tab): tab is BrowserTab =>
                      typeof tab?.id === 'string' &&
                      typeof tab?.url === 'string',
              )
            : [];
    } catch {
        return [];
    }
}

function readTabs(activeUrl: string): BrowserTab[] {
    const tabs = parseStoredTabs();

    return tabs.length > 0 ? tabs : [createTab(activeUrl)];
}

function tabTitle(url: string) {
    if (url === '') {
        return t('browser.new_tab');
    }

    try {
        return new URL(url).host || url;
    } catch {
        return url;
    }
}

const report = (caught: unknown) => toast.error(errorText(caught));

export function BrowserPanel({
    isVisible,
    onClose,
}: {
    isVisible: boolean;
    onClose: () => void;
}) {
    const [initial] = useState(() => {
        const stored = readUrl();
        const storedTabs = readTabs(stored);

        return {
            url: stored,
            tabs: storedTabs,
            activeId: (
                storedTabs.find((tab) => tab.url === stored) ?? storedTabs[0]
            ).id,
        };
    });
    const [url, setUrl] = useState(initial.url);
    const [tabs, setTabs] = useState(initial.tabs);
    const [activeId, setActiveId] = useState(initial.activeId);
    const [draft, setDraft] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const activeTab = useRef<HTMLDivElement>(null);
    const placeholder = useRef<HTMLDivElement>(null);
    const { width, setTo, handleProps } = useResizableWidth(
        WIDTH_STORAGE_KEY,
        DEFAULT_WIDTH,
        MIN_WIDTH,
        maxWidth,
    );
    const isActive = isVisible && url !== '';
    const covered = useNativeWebview(
        placeholder,
        url,
        isActive && !handleProps['data-dragging'],
        attempt,
    );

    useEffect(() => {
        const stop = onBrowserPage(setUrl);

        return () => {
            void stop.then((unlisten) => unlisten());
        };
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(URL_STORAGE_KEY, url);
        } catch {
            return;
        }
    }, [url]);

    useEffect(() => {
        setTabs((current) =>
            current.some((tab) => tab.id === activeId && tab.url !== url)
                ? current.map((tab) =>
                      tab.id === activeId ? { ...tab, url } : tab,
                  )
                : current,
        );
    }, [url, activeId]);

    useEffect(() => {
        try {
            localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs));
        } catch {
            return;
        }
    }, [tabs]);

    useEffect(() => {
        if (!isActive) {
            return;
        }

        const timer = window.setInterval(
            () => void ide.browserPoll().catch(() => undefined),
            POLL_MILLISECONDS,
        );

        return () => window.clearInterval(timer);
    }, [isActive]);

    useEffect(() => {
        if (isVisible) {
            activeTab.current?.scrollIntoView({
                block: 'nearest',
                inline: 'nearest',
            });
        }
    }, [activeId, isVisible, width]);

    const open = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        const address = (draft ?? url).trim();

        if (address === '') {
            return;
        }

        const field = event.currentTarget.querySelector('input');

        void ide
            .browserNavigate(address)
            .then((next) => {
                setUrl(next);
                setAttempt((count) => count + 1);
                field?.blur();
            })
            .catch(report);
    };

    const selectTab = (tab: BrowserTab) => {
        setActiveId(tab.id);
        setDraft(null);

        setUrl(tab.url);

        if (tab.url === '') {
            return;
        }

        void ide
            .browserNavigate(tab.url)
            .then((next) => {
                setUrl(next);
                setAttempt((count) => count + 1);
            })
            .catch(report);
    };

    const addTab = () => {
        const tab = createTab();

        setTabs((current) => [...current, tab]);
        selectTab(tab);
    };

    const closeTab = (id: string) => {
        const index = tabs.findIndex((tab) => tab.id === id);
        const remaining = tabs.filter((tab) => tab.id !== id);

        if (remaining.length === 0) {
            const tab = createTab();

            setTabs([tab]);
            selectTab(tab);

            return;
        }

        setTabs(remaining);

        if (id === activeId) {
            selectTab(remaining[Math.min(index, remaining.length - 1)]);
        }
    };

    const isExpanded = width >= maxWidth() - 1;

    const copyUrl = () => {
        void navigator.clipboard
            .writeText(url)
            .then(() => toast.success(t('browser.copied')))
            .catch(report);
    };

    const action = (
        label: string,
        icon: typeof X,
        onClick: () => void,
        disabled = url === '',
    ) => {
        const Icon = icon;

        return (
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title={label}
                aria-label={label}
                disabled={disabled}
                onClick={onClick}
                className="shrink-0 self-center text-muted-foreground"
            >
                <Icon aria-hidden="true" className="size-4" />
            </Button>
        );
    };

    return (
        <aside
            data-testid="browser-panel"
            aria-label={t('browser.title')}
            style={{ width }}
            className={cn(
                'max-w-[70%] shrink-0 border-l border-border',
                isVisible ? 'flex' : 'hidden',
            )}
        >
            <div
                {...handleProps}
                aria-label={t('browser.resize')}
                className="w-1.5 shrink-0 cursor-col-resize touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none data-[dragging=true]:bg-primary/60"
            />
            <div className="flex min-w-0 flex-1 flex-col pr-1 pb-3">
                <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border">
                    <div className="flex h-full min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:thin]">
                        {tabs.map((tab) => (
                            <div
                                key={tab.id}
                                ref={tab.id === activeId ? activeTab : null}
                                className={cn(
                                    'flex h-full max-w-56 min-w-28 shrink-0 items-center gap-2 rounded-none border-r border-border px-3 text-xs',
                                    tab.id === activeId
                                        ? 'border-t-2 border-t-primary bg-muted text-foreground'
                                        : 'border-t-2 border-t-transparent text-muted-foreground hover:bg-muted/50',
                                )}
                            >
                                <button
                                    type="button"
                                    aria-pressed={tab.id === activeId}
                                    title={tab.url || tabTitle(tab.url)}
                                    onClick={() => selectTab(tab)}
                                    className="flex min-w-0 flex-1 items-center gap-1.5"
                                >
                                    <Globe
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0"
                                    />
                                    <span className="truncate">
                                        {tabTitle(tab.url)}
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    title={t('browser.close_tab')}
                                    aria-label={`${t('browser.close_tab')} · ${tabTitle(tab.url)}`}
                                    onClick={() => closeTab(tab.id)}
                                    className="flex size-5 shrink-0 items-center justify-center rounded-[0.25rem] hover:bg-foreground/10"
                                >
                                    <X
                                        aria-hidden="true"
                                        className="size-3.5"
                                    />
                                </button>
                            </div>
                        ))}
                    </div>
                    {action(t('browser.new_tab'), Plus, addTab, false)}
                    {action(
                        isExpanded
                            ? t('browser.collapse')
                            : t('browser.expand'),
                        isExpanded ? Minimize2 : Maximize2,
                        () => setTo(isExpanded ? DEFAULT_WIDTH : maxWidth()),
                        false,
                    )}
                    {action(t('browser.close'), X, onClose, false)}
                </div>
                <div className="flex h-11 shrink-0 items-center gap-1">
                    {action(t('browser.back'), ArrowLeft, () => {
                        void ide.browserBack().catch(report);
                    })}
                    <form
                        onSubmit={open}
                        className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[1.25rem] bg-muted/60 pr-1 pl-3"
                    >
                        <Globe
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        <Input
                            data-testid="browser-address"
                            aria-label={t('browser.address')}
                            placeholder={t('browser.address_placeholder')}
                            value={draft ?? url}
                            spellCheck={false}
                            autoCapitalize="off"
                            autoCorrect="off"
                            onChange={(event) => setDraft(event.target.value)}
                            onFocus={(event) => event.target.select()}
                            onBlur={() => setDraft(null)}
                            onKeyDown={(event) => {
                                if (event.key === 'Escape') {
                                    event.currentTarget.blur();
                                }
                            }}
                            className="h-7 min-w-0 flex-1 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
                        />
                        {action(t('browser.reload'), RotateCw, () => {
                            void ide.browserReload().catch(report);
                        })}
                    </form>
                    {action(t('browser.copy_url'), Copy, copyUrl)}
                    {action(t('browser.open_external'), ExternalLink, () => {
                        void ide.browserOpenExternal(url).catch(report);
                    })}
                </div>
                <div
                    ref={placeholder}
                    className="flex min-h-0 flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground"
                >
                    {url === ''
                        ? t('browser.empty')
                        : covered
                          ? t('browser.covered')
                          : null}
                </div>
            </div>
        </aside>
    );
}
