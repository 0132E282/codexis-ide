import { useState } from 'react';

import { Badge } from '@/components/ui/badge';

import { Button } from '@/components/ui/button';

import { Field, FieldLabel } from '@/components/ui/field';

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

export const SELECT_CLASS =
    'h-8 rounded-sm border border-input bg-card px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const SOURCES: ServerSourceSetting[] = [
    'auto',
    'vscode',
    'path',
    'download',
];

export const EXTENSION_ROOTS: ExtensionRoot[] = [
    'vscode',
    'insiders',
    'cursor',
    'vscodium',
];

export const STATE_VARIANT: Record<
    ServerState,
    'default' | 'secondary' | 'destructive' | 'outline'
> = {
    missing: 'outline',
    stopped: 'secondary',
    starting: 'secondary',
    running: 'default',
    error: 'destructive',
};

export const reason = (key: string) => {
    const text = t(`errors.${key}`);

    return text === `errors.${key}` ? key : text;
};

export const originLabel = (origin: ServerCandidate['origin']) =>
    t(`extensions_tab.origin_${origin}`);

export const selectedCandidate = (info: LanguageServerInfo) =>
    info.selected === null ? null : (info.candidates[info.selected] ?? null);

export function InstallHintText({ info }: { info: LanguageServerInfo }) {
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

export function ServerDetail({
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
                <span className="ml-auto flex items-center gap-2">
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
