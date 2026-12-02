import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { LimitCli } from '@/hooks/use-active-limits';
import { errorText } from '@/lib/ide';
import { ideSettings } from '@/lib/ide-settings';
import { DEFAULT_MODEL_PRICES, type ModelPrice } from '@/lib/model-pricing';
import { ApiKeySection } from '@/components/shell/settings-tabs/api-key-section';
import { MachineResources } from '@/components/shell/machine-resources';
import { SessionCleanupPanel } from '@/components/shell/session-cleanup-panel';
import {
    QuotaSection,
    type ChosenPlans,
} from '@/components/shell/usage-limits';
import {
    buildUsageRows,
    CLI_LABELS,
    TokenAnalytics,
} from '@/components/shell/usage-sections';
import {
    ideUsage,
    type DailyUsage,
    type SessionLogUsage,
} from '@/lib/ide-usage';
import { t } from '@/lib/i18n';

const ManageAccountsPage = lazy(() =>
    import('@/components/shell/manage-accounts-page').then((module) => ({
        default: module.ManageAccountsPage,
    })),
);

let lastSessionLogs: SessionLogUsage[] | null = null;

export function UsagePage() {
    const [pageTab, setPageTab] = useState<'token_usage' | 'machine_resources'>(
        'token_usage',
    );
    const [plans, setPlans] = useState<ChosenPlans>(null);
    const [prices, setPrices] = useState<ModelPrice[]>(DEFAULT_MODEL_PRICES);
    const [showQuotaRings, setShowQuotaRings] = useState<boolean | null>(null);
    const [settingsFailure, setSettingsFailure] = useState<string | null>(null);
    const [managing, setManaging] = useState<LimitCli | null>(null);
    const [history, setHistory] = useState<DailyUsage[] | null>(null);
    const [historyFailure, setHistoryFailure] = useState<string | null>(null);
    const [sessionLogs, setSessionLogs] = useState<SessionLogUsage[] | null>(
        lastSessionLogs,
    );
    const [sessionLogsFailure, setSessionLogsFailure] = useState<string | null>(
        null,
    );
    const [isScanning, setIsScanning] = useState(true);

    useEffect(() => {
        let cancelled = false;

        ideUsage
            .history()
            .then((rows) => !cancelled && setHistory(rows))
            .catch(
                (caught: unknown) =>
                    !cancelled && setHistoryFailure(errorText(caught)),
            );

        ideUsage
            .sessionLogs()
            .then((rows) => {
                lastSessionLogs = rows;

                if (!cancelled) {
                    setSessionLogs(rows);
                    setSessionLogsFailure(null);
                }
            })
            .catch(
                (caught: unknown) =>
                    !cancelled && setSessionLogsFailure(errorText(caught)),
            )
            .finally(() => !cancelled && setIsScanning(false));

        ideSettings
            .get()
            .then((settings) => {
                if (!cancelled) {
                    setPlans({
                        claude: settings.claudePlan,
                        codex: settings.codexPlan,
                    });
                    setPrices(settings.modelPrices);
                    setShowQuotaRings(settings.showQuotaRings);
                }
            })
            .catch(
                (caught: unknown) =>
                    !cancelled && setSettingsFailure(errorText(caught)),
            );

        return () => {
            cancelled = true;
        };
    }, []);

    const rows = useMemo(
        () => buildUsageRows(sessionLogs, sessionLogsFailure !== null, history),
        [sessionLogs, sessionLogsFailure, history],
    );

    const changeQuotaRings = (checked: boolean) => {
        setShowQuotaRings(checked);
        setSettingsFailure(null);
        ideSettings
            .update({ showQuotaRings: checked })
            .then((saved) => setShowQuotaRings(saved.showQuotaRings))
            .catch((caught: unknown) => {
                setShowQuotaRings(!checked);
                setSettingsFailure(errorText(caught));
            });
    };

    return (
        <section
            aria-label={t('usage_page.ai_statistics')}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
            <header className="flex h-12 shrink-0 items-center border-b px-6">
                <h1 className="text-base font-semibold">
                    {t('usage_page.ai_statistics')}
                </h1>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="w-full px-6 py-4">
                    {managing !== null ? (
                        <Suspense fallback={null}>
                            <div className="animate-in duration-200 fade-in-0 slide-in-from-right-2 motion-reduce:animate-none">
                                <ManageAccountsPage
                                    cli={managing}
                                    title={CLI_LABELS[managing]}
                                    onBack={() => setManaging(null)}
                                    onChanged={() => undefined}
                                    apiKey={
                                        managing === 'claude' ? (
                                            <ApiKeySection />
                                        ) : undefined
                                    }
                                />
                            </div>
                        </Suspense>
                    ) : (
                        <Tabs
                            value={pageTab}
                            onValueChange={(value) =>
                                setPageTab(value as typeof pageTab)
                            }
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <TabsList className="h-auto gap-1 rounded-full bg-transparent p-0">
                                    <TabsTrigger
                                        value="token_usage"
                                        className="h-8 rounded-full px-4 text-sm transition-colors duration-150 data-[state=active]:bg-muted data-[state=active]:shadow-none motion-reduce:transition-none"
                                    >
                                        {t('usage_page.token_usage')}
                                    </TabsTrigger>
                                    <TabsTrigger
                                        value="machine_resources"
                                        className="h-8 rounded-full px-4 text-sm transition-colors duration-150 data-[state=active]:bg-muted data-[state=active]:shadow-none motion-reduce:transition-none"
                                    >
                                        {t('usage_page.machine_resources')}
                                    </TabsTrigger>
                                </TabsList>
                                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                    {t('usage_page.show_quota_rings')}
                                    <Switch
                                        checked={showQuotaRings ?? true}
                                        disabled={showQuotaRings === null}
                                        onCheckedChange={changeQuotaRings}
                                    />
                                </label>
                            </div>
                            {settingsFailure !== null && (
                                <p
                                    role="alert"
                                    className="mt-2 text-xs text-destructive"
                                >
                                    {settingsFailure}
                                </p>
                            )}
                            <TabsContent
                                value="token_usage"
                                className="flex animate-in flex-col gap-6 pt-4 duration-150 ease-out fade-in-0 motion-reduce:animate-none"
                            >
                                <QuotaSection
                                    plans={plans}
                                    onManage={setManaging}
                                />
                                <hr className="border-border" />
                                <TokenAnalytics
                                    rows={rows}
                                    failure={
                                        sessionLogsFailure ?? historyFailure
                                    }
                                    isScanning={isScanning}
                                    prices={prices}
                                    plans={plans}
                                />
                            </TabsContent>
                            <TabsContent
                                value="machine_resources"
                                className="flex animate-in flex-col gap-6 pt-4 duration-150 ease-out fade-in-0 motion-reduce:animate-none"
                            >
                                <MachineResources />
                                <SessionCleanupPanel
                                    active={pageTab === 'machine_resources'}
                                />
                            </TabsContent>
                        </Tabs>
                    )}
                </div>
            </div>
        </section>
    );
}
