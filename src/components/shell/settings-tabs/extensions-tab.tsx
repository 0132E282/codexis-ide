import { Blocks, ChevronDown } from 'lucide-react';
import csharpLogo from 'material-icon-theme/icons/csharp.svg';
import phpLogo from 'material-icon-theme/icons/php.svg';
import rustLogo from 'material-icon-theme/icons/rust.svg';
import tailwindLogo from 'material-icon-theme/icons/tailwindcss.svg';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/hooks/use-confirm';
import { t } from '@/lib/i18n';
import { ideLanguageServer } from '@/lib/ide-language-server';
import type {
    ExtensionRoot,
    LanguageServerInfo,
    ServerCandidate,
    ServerSourceSetting,
    ServerState,
} from '@/lib/ide-language-server';
import { cn } from '@/lib/utils';
import { SettingsCard } from './settings-layout';

const SERVER_LOGOS = new Map([
    ['rust-analyzer', rustLogo],
    ['intelephense', phpLogo],
    ['tailwindcss', tailwindLogo],
    ['csharp-ls', csharpLogo],
]);

const SELECT_CLASS =
    'h-8 min-w-0 max-w-full rounded-sm border border-input bg-card px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

const SOURCES: ServerSourceSetting[] = ['auto', 'vscode', 'path', 'download'];
const EXTENSION_ROOTS: ExtensionRoot[] = [
    'vscode',
    'insiders',
    'cursor',
    'vscodium',
];

const STATE_VARIANT: Record<
    ServerState,
    'default' | 'secondary' | 'destructive' | 'outline'
> = {
    missing: 'outline',
    stopped: 'secondary',
    starting: 'secondary',
    running: 'default',
    error: 'destructive',
};

const reason = (key: string) => {
    const text = t(`errors.${key}`);

    return text === `errors.${key}` ? key : text;
};

const originLabel = (origin: ServerCandidate['origin']) =>
    t(`extensions_tab.origin_${origin}`);

const selectedCandidate = (info: LanguageServerInfo) =>
    info.selected === null ? null : (info.candidates[info.selected] ?? null);

function InstallHintText({ info }: { info: LanguageServerInfo }) {
    if (info.installHint === null) {
        return null;
    }

    return (
        <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
            {t(info.installHint.messageKey, {
                name: info.installHint.displayName,
                extension: info.installHint.extensionId ?? '',
            })}
        </p>
    );
}

function ServerDetail({
    info,
    busy,
    onConfigure,
    onRestart,
    onStop,
    onInstall,
    onUninstall,
}: {
    info: LanguageServerInfo;
    busy: boolean;
    onConfigure: (
        source: ServerSourceSetting,
        extensionRoot: ExtensionRoot | null,
    ) => void;
    onRestart: () => void;
    onStop: () => void;
    onInstall: () => void;
    onUninstall: () => void;
}) {
    const [log, setLog] = useState<string[] | null>(null);
    const [logError, setLogError] = useState<string | null>(null);
    const idPrefix = `extensions-${info.id}`;

    const showLog = async () => {
        setLogError(null);

        try {
            setLog(await ideLanguageServer.log(null, info.id));
        } catch (failure) {
            setLogError(String(failure));
        }
    };

    return (
        <div className="flex animate-in flex-col gap-3 p-3 duration-150 ease-out fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
            <div className="flex flex-wrap items-end gap-3">
                <Field>
                    <FieldLabel htmlFor={`${idPrefix}-source`}>
                        {t('extensions_tab.source_setting')}
                    </FieldLabel>
                    <select
                        id={`${idPrefix}-source`}
                        value={info.source}
                        disabled={busy}
                        onChange={(event) =>
                            onConfigure(
                                event.target.value as ServerSourceSetting,
                                info.extensionRoot,
                            )
                        }
                        className={SELECT_CLASS}
                    >
                        {SOURCES.map((source) => (
                            <option key={source} value={source}>
                                {t(`extensions_tab.source_${source}`)}
                            </option>
                        ))}
                    </select>
                </Field>
                {info.source === 'vscode' && (
                    <Field>
                        <FieldLabel htmlFor={`${idPrefix}-root`}>
                            {t('extensions_tab.extension_root')}
                        </FieldLabel>
                        <select
                            id={`${idPrefix}-root`}
                            value={info.extensionRoot ?? ''}
                            disabled={busy}
                            onChange={(event) =>
                                onConfigure(
                                    info.source,
                                    event.target.value === ''
                                        ? null
                                        : (event.target.value as ExtensionRoot),
                                )
                            }
                            className={SELECT_CLASS}
                        >
                            <option value="">
                                {t('extensions_tab.root_any')}
                            </option>
                            {EXTENSION_ROOTS.map((root) => (
                                <option key={root} value={root}>
                                    {originLabel(root)}
                                </option>
                            ))}
                        </select>
                    </Field>
                )}
                <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                    {info.canDownload && (
                        <Button
                            type="button"
                            size="sm"
                            disabled={busy}
                            onClick={onInstall}
                        >
                            {busy
                                ? t('extensions_tab.installing')
                                : t('extensions_tab.install')}
                        </Button>
                    )}
                    {info.candidates.some(
                        (candidate) => candidate.origin === 'download',
                    ) && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={onUninstall}
                        >
                            {t('extensions_tab.uninstall')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || !info.enabled}
                        onClick={onRestart}
                    >
                        {t('extensions_tab.restart')}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                            busy ||
                            (info.state !== 'running' &&
                                info.state !== 'starting')
                        }
                        onClick={onStop}
                    >
                        {t('extensions_tab.stop')}
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void showLog()}
                    >
                        {t('extensions_tab.show_log')}
                    </Button>
                </span>
            </div>
            {info.lastError !== null && (
                <p role="alert" className="text-xs text-destructive">
                    {reason(info.lastError)}
                </p>
            )}
            <InstallHintText info={info} />
            {info.canDownload && (
                <p className="text-xs text-muted-foreground">
                    {t('extensions_tab.install_hint', { name: info.name })}
                </p>
            )}
            <div>
                <h4 className="mb-1 text-xs font-medium text-muted-foreground">
                    {t('extensions_tab.found')}
                </h4>
                {info.candidates.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                        {t('extensions_tab.none_found')}
                    </p>
                ) : (
                    <ul className="flex flex-col gap-1.5">
                        {info.candidates.map((candidate, index) => (
                            <li
                                key={`${candidate.origin}:${candidate.path}`}
                                className={cn(
                                    'flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-xs',
                                    index === info.selected && 'bg-accent/40',
                                )}
                            >
                                <span className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium">
                                        {candidate.label}
                                    </span>
                                    {candidate.version !== null && (
                                        <span className="text-muted-foreground">
                                            {candidate.version}
                                        </span>
                                    )}
                                    <Badge variant="secondary">
                                        {originLabel(candidate.origin)}
                                    </Badge>
                                    {index === info.selected && (
                                        <Badge>
                                            {t('extensions_tab.in_use')}
                                        </Badge>
                                    )}
                                </span>
                                <span
                                    title={candidate.path}
                                    className="break-all font-mono text-muted-foreground"
                                >
                                    {candidate.path}
                                </span>
                                {candidate.problem !== null && (
                                    <span className="text-destructive">
                                        {reason(candidate.problem)}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            {logError !== null && (
                <p role="alert" className="text-xs text-destructive">
                    {logError}
                </p>
            )}
            {log !== null && (
                <pre
                    aria-label={t('extensions_tab.log')}
                    className="max-h-48 animate-in overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs duration-150 fade-in-0 motion-reduce:animate-none"
                >
                    {log.length === 0
                        ? t('extensions_tab.log_empty')
                        : log.join('\n')}
                </pre>
            )}
        </div>
    );
}

export function ExtensionsTab() {
    const [servers, setServers] = useState<LanguageServerInfo[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const { confirm, dialog } = useConfirm();

    const load = useCallback(async () => {
        try {
            setServers(await ideLanguageServer.list());
            setError(null);
        } catch (failure) {
            setError(String(failure));
        }
    }, []);

    useEffect(() => {
        let stop: (() => void) | undefined;
        let active = true;

        void load();

        try {
            void ideLanguageServer
                .onStatus(() => void load())
                .then((unlisten) => {
                    if (active) {
                        stop = unlisten;
                    } else {
                        unlisten();
                    }
                })
                .catch(() => {});
        } catch {
            // * No backend to listen to.
        }

        return () => {
            active = false;
            stop?.();
        };
    }, [load]);

    const run = async (
        info: LanguageServerInfo,
        job: () => Promise<unknown>,
    ) => {
        setBusyId(info.id);

        try {
            await job();
            await load();
        } catch (failure) {
            toast.error(String(failure));
        } finally {
            setBusyId(null);
        }
    };

    const configure = (
        info: LanguageServerInfo,
        enabled: boolean,
        source: ServerSourceSetting,
        extensionRoot: ExtensionRoot | null,
    ) =>
        run(info, async () => {
            const saved = await ideLanguageServer.configure(
                info.id,
                enabled,
                source,
                extensionRoot,
            );

            setServers(
                (current) =>
                    current?.map((item) =>
                        item.id === saved.id ? saved : item,
                    ) ?? current,
            );
        });

    const toggle = async (info: LanguageServerInfo, enabled: boolean) => {
        if (
            enabled &&
            !(await confirm({
                title: t('extensions_tab.enable_title', { name: info.name }),
                description:
                    t('extensions_tab.enable_warning') +
                    (info.id === 'intelephense'
                        ? ` ${t('extensions_tab.intelephense_license')}`
                        : ''),
                action: t('extensions_tab.enable_action'),
            }))
        ) {
            return;
        }

        await configure(info, enabled, info.source, info.extensionRoot);
    };

    if (error !== null && servers === null) {
        return (
            <p role="alert" className="text-sm text-destructive">
                {t('extensions_tab.load_failed')} {error}
            </p>
        );
    }

    if (servers === null) {
        return (
            <p className="text-sm text-muted-foreground">
                {t('common.loading')}
            </p>
        );
    }

    return (
        <div className="flex flex-col gap-3">
            {dialog}
            <p className="text-xs text-muted-foreground">
                {t('extensions_tab.intro')}
            </p>
            <div className="@container">
                <div className="grid items-start gap-3 @2xl:grid-cols-2">
                    {servers.map((info) => {
                        const candidate = selectedCandidate(info);
                        const logo = SERVER_LOGOS.get(info.id);
                        const open = openId === info.id;
                        const detailId = `extensions-${info.id}-details`;

                        return (
                            <SettingsCard
                                key={info.id}
                                className="min-w-0 [overflow-wrap:anywhere]"
                            >
                                <div className="relative">
                                    <button
                                        type="button"
                                        aria-expanded={open}
                                        aria-controls={
                                            open ? detailId : undefined
                                        }
                                        onClick={() =>
                                            setOpenId(open ? null : info.id)
                                        }
                                        className="flex w-full flex-col gap-3 rounded-lg p-4 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
                                    >
                                        <span className="flex w-full items-center gap-2 pr-12">
                                            {logo ? (
                                                <img
                                                    src={logo}
                                                    alt=""
                                                    className="size-6 shrink-0"
                                                />
                                            ) : (
                                                <Blocks
                                                    aria-hidden="true"
                                                    className="size-6 shrink-0 text-muted-foreground"
                                                />
                                            )}
                                            <span className="text-sm font-semibold">
                                                {info.name}
                                            </span>
                                            <ChevronDown
                                                aria-hidden="true"
                                                className={cn(
                                                    'ml-auto size-4 shrink-0 text-muted-foreground motion-safe:transition-transform',
                                                    open && 'rotate-180',
                                                )}
                                            />
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {info.languages.join(', ')}
                                        </span>
                                        <span className="flex w-full flex-wrap items-center gap-2 text-xs">
                                            <Badge
                                                variant={
                                                    STATE_VARIANT[info.state]
                                                }
                                            >
                                                {t(
                                                    `extensions_tab.state_${info.state}`,
                                                )}
                                            </Badge>
                                            {candidate ? (
                                                <>
                                                    <Badge variant="outline">
                                                        {originLabel(
                                                            candidate.origin,
                                                        )}
                                                    </Badge>
                                                    <span className="text-muted-foreground">
                                                        {candidate.label}
                                                        {candidate.version !==
                                                        null
                                                            ? ` ${candidate.version}`
                                                            : ''}
                                                    </span>
                                                </>
                                            ) : (
                                                info.state !== 'missing' && (
                                                    <Badge variant="outline">
                                                        {t(
                                                            'extensions_tab.not_installed',
                                                        )}
                                                    </Badge>
                                                )
                                            )}
                                        </span>
                                    </button>
                                    <Switch
                                        className="absolute top-7 right-4 -translate-y-1/2"
                                        aria-label={t(
                                            'extensions_tab.enable_server',
                                            { name: info.name },
                                        )}
                                        checked={info.enabled}
                                        disabled={busyId === info.id}
                                        onCheckedChange={(checked) =>
                                            void toggle(info, checked)
                                        }
                                    />
                                </div>
                                {open && (
                                    <div id={detailId}>
                                        <ServerDetail
                                            info={info}
                                            busy={busyId === info.id}
                                            onConfigure={(
                                                source,
                                                extensionRoot,
                                            ) =>
                                                void configure(
                                                    info,
                                                    info.enabled,
                                                    source,
                                                    extensionRoot,
                                                )
                                            }
                                            onRestart={() =>
                                                void run(info, () =>
                                                    ideLanguageServer.restart(
                                                        null,
                                                        info.id,
                                                    ),
                                                )
                                            }
                                            onInstall={() =>
                                                void run(info, () =>
                                                    ideLanguageServer.install(
                                                        info.id,
                                                    ),
                                                )
                                            }
                                            onUninstall={() =>
                                                void run(info, () =>
                                                    ideLanguageServer.uninstall(
                                                        info.id,
                                                    ),
                                                )
                                            }
                                            onStop={() =>
                                                void run(info, () =>
                                                    ideLanguageServer.stop(
                                                        null,
                                                        info.id,
                                                    ),
                                                )
                                            }
                                        />
                                    </div>
                                )}
                            </SettingsCard>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
