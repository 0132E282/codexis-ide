import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';
import { errorText } from '@/lib/ide';
import { ideConnections, type ConnectionOverview } from '@/lib/ide-connections';
import { SettingsCard, SettingsHeading } from '../settings-layout';
import { AddConnectionForm } from './add-connection-form';
import { ConnectionRow } from './connection-row';

export function ConnectionsSection() {
    const [overview, setOverview] = useState<ConnectionOverview | null>(null);
    const [busy, setBusy] = useState(false);
    const [signingIn, setSigningIn] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);

    const fail = (caught: unknown) => setNotice(errorText(caught));

    useEffect(() => {
        ideConnections.list().then(setOverview).catch(fail);

        return () => {
            ideConnections.cancelSignIn().catch(fail);
        };
    }, []);

    const run = (action: () => Promise<void>) => {
        setBusy(true);
        setNotice(null);
        action()
            .catch(fail)
            .finally(() => {
                setBusy(false);
                setSigningIn(false);
            });
    };

    return (
        <section
            className="flex flex-col gap-2"
            aria-labelledby="settings-connections"
        >
            <SettingsHeading id="settings-connections">
                {t('connections.title')}
            </SettingsHeading>
            <p className="text-sm text-muted-foreground">
                {t('connections.hint')}
            </p>
            {notice !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {notice}
                </p>
            )}
            {signingIn && (
                <div className="flex flex-wrap items-center gap-3">
                    <p role="status" className="text-sm">
                        {t('connections.waiting')}
                    </p>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                            void ideConnections.cancelSignIn().catch(fail)
                        }
                    >
                        {t('connections.cancel')}
                    </Button>
                </div>
            )}
            {overview !== null && (
                <SettingsCard>
                    {overview.connections.map((connection) => {
                        const service = overview.services.find(
                            (entry) => entry.id === connection.service,
                        );

                        return (
                            service !== undefined && (
                                <ConnectionRow
                                    key={connection.id}
                                    connection={connection}
                                    service={service}
                                    busy={busy}
                                    onTargets={(targets) =>
                                        run(async () =>
                                            setOverview(
                                                await ideConnections.setTargets(
                                                    connection.id,
                                                    targets,
                                                ),
                                            ),
                                        )
                                    }
                                    onSignIn={(target) => {
                                        setSigningIn(true);
                                        run(async () =>
                                            setOverview(
                                                await ideConnections.signIn(
                                                    connection.id,
                                                    target,
                                                ),
                                            ),
                                        );
                                    }}
                                    onRemove={() =>
                                        run(async () => {
                                            const removed =
                                                await ideConnections.remove(
                                                    connection.id,
                                                );

                                            setOverview(removed.overview);

                                            if (removed.signOutFailed) {
                                                setNotice(
                                                    t(
                                                        'connections.sign_out_failed',
                                                    ),
                                                );
                                            }
                                        })
                                    }
                                />
                            )
                        );
                    })}
                    <AddConnectionForm
                        overview={overview}
                        onChanged={setOverview}
                    />
                </SettingsCard>
            )}
        </section>
    );
}
