import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/hooks/use-confirm';
import { t } from '@/lib/i18n';
import type {
    ExtensionRoot,
    LanguageServerInfo,
    ServerSourceSetting,
} from '@/lib/ide-language-server';
import { ideLanguageServer } from '@/lib/ide-language-server';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
    STATE_VARIANT,
    ServerDetail,
    originLabel,
    selectedCandidate,
} from './language-server-detail';

export function ExtensionsPage() {
    return (
        <section
            aria-labelledby="extensions-page-title"
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
            <header className="flex h-12 shrink-0 items-center border-b px-6">
                <h1
                    id="extensions-page-title"
                    className="text-base font-semibold"
                >
                    {t('extensions_tab.title')}
                </h1>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                <LanguageServers />
            </div>
        </section>
    );
}

export function LanguageServers() {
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
            <div className="overflow-x-auto rounded-md border text-xs">
                <table className="w-full text-left">
                    <thead className="bg-muted/50 text-muted-foreground">
                        <tr>
                            <th className="px-2 py-1.5 font-medium">
                                {t('extensions_tab.language')}
                            </th>
                            <th className="px-2 py-1.5 font-medium">
                                {t('extensions_tab.server')}
                            </th>
                            <th className="w-full px-2 py-1.5 font-medium">
                                {t('extensions_tab.source_in_use')}
                            </th>
                            <th className="px-2 py-1.5 font-medium">
                                {t('extensions_tab.state')}
                            </th>
                            <th className="px-2 py-1.5 font-medium">
                                {t('extensions_tab.enabled')}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {servers.map((info) => {
                            const candidate = selectedCandidate(info);
                            const open = openId === info.id;

                            return (
                                <Fragment key={info.id}>
                                    <tr
                                        className="cursor-pointer border-t transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none"
                                        onClick={() =>
                                            setOpenId(open ? null : info.id)
                                        }
                                    >
                                        <td className="px-2 py-1.5">
                                            {info.languages.join(', ')}
                                        </td>
                                        <td className="px-2 py-1.5">
                                            <button
                                                type="button"
                                                aria-expanded={open}
                                                className="text-left font-medium whitespace-nowrap underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                            >
                                                {info.name}
                                            </button>
                                        </td>
                                        <td className="px-2 py-1.5">
                                            {candidate === null ? (
                                                <Badge variant="outline">
                                                    {t(
                                                        'extensions_tab.not_installed',
                                                    )}
                                                </Badge>
                                            ) : (
                                                <span className="flex flex-wrap items-center gap-2">
                                                    <Badge variant="secondary">
                                                        {originLabel(
                                                            candidate.origin,
                                                        )}
                                                    </Badge>
                                                    <span>
                                                        {candidate.label}
                                                        {candidate.version !==
                                                        null
                                                            ? ` ${candidate.version}`
                                                            : ''}
                                                    </span>
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-2 py-1.5">
                                            <Badge
                                                variant={
                                                    STATE_VARIANT[info.state]
                                                }
                                            >
                                                {t(
                                                    `extensions_tab.state_${info.state}`,
                                                )}
                                            </Badge>
                                        </td>
                                        <td
                                            className="px-2 py-1.5"
                                            onClick={(event) =>
                                                event.stopPropagation()
                                            }
                                        >
                                            <Switch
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
                                        </td>
                                    </tr>
                                    {open && (
                                        <tr className="border-t bg-muted/20">
                                            <td colSpan={5}>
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
                                            </td>
                                        </tr>
                                    )}
                                </Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
