import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { LoaderCircle } from 'lucide-react';
import { errorText, ide, onRemoteConnected, type RemoteInfo } from '@/lib/ide';
import { t } from '@/lib/i18n';

/** Pairs the phone app: shows a QR code that holds the address and one-time token of the local server. */
export function ConnectPhoneDialog({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    const [info, setInfo] = useState<RemoteInfo | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [phones, setPhones] = useState(0);
    const [hasConnected, setHasConnected] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const refreshGeneration = useRef(0);
    const openRef = useRef(open);

    // * The server runs only while the dialog is open: closing it stops the server and drops every phone.
    useEffect(() => {
        if (!open) {
            openRef.current = false;

            return;
        }

        let cancelled = false;
        let unlisten: (() => void) | undefined;

        openRef.current = true;
        void onRemoteConnected((count) => {
            setPhones(count);

            if (count > 0) {
                setHasConnected(true);
            }
        })
            .then((stop) => {
                if (cancelled) {
                    stop();
                } else {
                    unlisten = stop;
                }
            })
            .catch((caught) => {
                if (!cancelled) {
                    setFailure(errorText(caught));
                }
            });
        ide.remoteStart()
            .then((next) => {
                if (cancelled) {
                    void ide.remoteStop().catch(() => undefined);
                } else {
                    setInfo(next);
                }
            })
            .catch((caught) => !cancelled && setFailure(errorText(caught)));

        return () => {
            cancelled = true;
            refreshGeneration.current += 1;
            unlisten?.();
            openRef.current = false;
            setInfo(null);
            setFailure(null);
            setPhones(0);
            setHasConnected(false);
            setIsRefreshing(false);
            void ide.remoteStop().catch(() => undefined);
        };
    }, [open]);

    const refreshCode = async () => {
        if (isRefreshing) {
            return;
        }

        const generation = refreshGeneration.current + 1;
        refreshGeneration.current = generation;
        setIsRefreshing(true);
        setFailure(null);
        setInfo(null);
        setPhones(0);
        setHasConnected(false);

        try {
            await ide.remoteStop();

            if (!openRef.current || refreshGeneration.current !== generation) {
                return;
            }

            const next = await ide.remoteStart();

            if (!openRef.current || refreshGeneration.current !== generation) {
                await ide.remoteStop();

                return;
            }

            setInfo(next);
        } catch (caught) {
            if (openRef.current && refreshGeneration.current === generation) {
                setFailure(errorText(caught));
            }
        } finally {
            if (refreshGeneration.current === generation) {
                setIsRefreshing(false);
            }
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('common.connect_phone')}</DialogTitle>
                    <DialogDescription>
                        {t('connect_phone_dialog.open_the_app_on')}
                    </DialogDescription>
                </DialogHeader>
                <p className="rounded-md border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    {t('connect_phone_dialog.lan_scope')}
                </p>
                {failure !== null ? (
                    <p role="alert" className="text-sm text-destructive">
                        {failure}
                    </p>
                ) : info === null ? (
                    <p className="text-sm text-muted-foreground">
                        {t('connect_phone_dialog.opening_connection')}
                    </p>
                ) : (
                    <div className="flex flex-col items-center gap-3">
                        <div className="rounded-lg border bg-white p-3 shadow-sm">
                            <QRCodeSVG
                                value={JSON.stringify({ v: 1, ...info })}
                                size={208}
                                title={t(
                                    'connect_phone_dialog.qr_code_to_connect',
                                )}
                            />
                        </div>
                        <p className="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground tabular-nums">
                            {info.host}:{info.port}
                        </p>
                        <p role="status" className="text-sm">
                            {phones > 0
                                ? t(
                                      'connect_phone_dialog.count_phone_sconnected',
                                      {
                                          count: phones,
                                      },
                                  )
                                : hasConnected
                                  ? t('connect_phone_dialog.connection_lost')
                                  : t(
                                        'connect_phone_dialog.no_phone_connected_yet',
                                    )}
                        </p>
                    </div>
                )}
                <div className="space-y-2 rounded-md border bg-card/40 p-3 text-xs leading-relaxed text-muted-foreground">
                    <p>{t('connect_phone_dialog.refresh_warning')}</p>
                    <p>{t('connect_phone_dialog.anyone_who_scans_this')}</p>
                </div>
                <DialogFooter>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => void refreshCode()}
                        disabled={
                            isRefreshing || (info === null && failure === null)
                        }
                    >
                        {isRefreshing && (
                            <LoaderCircle
                                aria-hidden="true"
                                className="animate-spin motion-reduce:animate-none"
                            />
                        )}
                        {isRefreshing
                            ? t('connect_phone_dialog.refreshing_code')
                            : t('connect_phone_dialog.refresh_code')}
                    </Button>
                    <Button type="button" variant="outline" onClick={onClose}>
                        {t('common.disconnect')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
