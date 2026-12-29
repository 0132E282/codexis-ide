import { ArrowLeft, ArrowRight, ExternalLink, RotateCw, X } from 'lucide-react';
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

const report = (caught: unknown) => toast.error(errorText(caught));

export function BrowserPanel({
    isVisible,
    onClose,
}: {
    isVisible: boolean;
    onClose: () => void;
}) {
    const [url, setUrl] = useState(readUrl);
    const [draft, setDraft] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const placeholder = useRef<HTMLDivElement>(null);
    const { width, handleProps } = useResizableWidth(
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
        if (!isActive) {
            return;
        }

        const timer = window.setInterval(
            () => void ide.browserPoll().catch(() => undefined),
            POLL_MILLISECONDS,
        );

        return () => window.clearInterval(timer);
    }, [isActive]);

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
                className="shrink-0 text-muted-foreground"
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
                <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border">
                    {action(t('browser.back'), ArrowLeft, () => {
                        void ide.browserBack().catch(report);
                    })}
                    {action(t('browser.forward'), ArrowRight, () => {
                        void ide.browserForward().catch(report);
                    })}
                    {action(t('browser.reload'), RotateCw, () => {
                        void ide.browserReload().catch(report);
                    })}
                    <form onSubmit={open} className="min-w-0 flex-1">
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
                            className="h-7 text-xs"
                        />
                    </form>
                    {action(t('browser.open_external'), ExternalLink, () => {
                        void ide.browserOpenExternal(url).catch(report);
                    })}
                    {action(t('browser.close'), X, onClose, false)}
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
