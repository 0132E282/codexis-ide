import { useState } from 'react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';
import type {
    ConnectionService,
    ConnectionTarget,
    McpConnection,
} from '@/lib/ide-connections';
import { CheckList, TARGET_NAMES } from './target-picker';

export function ConnectionRow({
    connection,
    service,
    busy,
    onTargets,
    onSignIn,
    onRemove,
}: {
    connection: McpConnection;
    service: ConnectionService;
    busy: boolean;
    onTargets: (targets: ConnectionTarget[]) => void;
    onSignIn: (target: ConnectionTarget) => void;
    onRemove: () => void;
}) {
    const [confirming, setConfirming] = useState(false);
    const name = `${service.name} · ${connection.label}`;

    return (
        <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold">{name}</p>
                    <p className="break-words text-xs text-muted-foreground">
                        {[
                            connection.account,
                            ...connection.products.map((product) =>
                                t(`connections.product_${product}`),
                            ),
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </p>
                </div>
                {connection.hasSecret && service.auth !== 'ownClient' && (
                    <Badge variant="outline">
                        {t('connections.token_saved')}
                    </Badge>
                )}
                <AlertDialog open={confirming} onOpenChange={setConfirming}>
                    <AlertDialogTrigger asChild>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                        >
                            {t('common.delete')}
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                {t('connections.remove_title', { name })}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {t('connections.remove_text')}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>
                                {t('connections.keep')}
                            </AlertDialogCancel>
                            <AlertDialogAction onClick={onRemove}>
                                {t('common.delete')}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </div>
            <CheckList
                idPrefix={`connection-${connection.id}`}
                legend={t('connections.load_in')}
                options={service.targets}
                selected={connection.targets}
                name={(target) => TARGET_NAMES[target]}
                disabled={busy}
                onChange={onTargets}
            />
            {connection.needsSignIn && connection.targets.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {connection.targets.map((target) => (
                        <Button
                            key={target}
                            type="button"
                            size="sm"
                            variant={
                                connection.signedIn.includes(target)
                                    ? 'outline'
                                    : 'default'
                            }
                            disabled={busy}
                            onClick={() => onSignIn(target)}
                        >
                            {t(
                                connection.signedIn.includes(target)
                                    ? 'connections.sign_in_again'
                                    : 'connections.sign_in',
                                { target: TARGET_NAMES[target] },
                            )}
                        </Button>
                    ))}
                </div>
            )}
        </div>
    );
}
