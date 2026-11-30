import { lazy, Suspense, useState } from 'react';

// * Rarely opened: each dialog is fetched the first time it is asked for, so the first paint stays light.
const ConnectPhoneDialog = lazy(() =>
    import('@/components/shell/connect-phone-dialog').then((module) => ({
        default: module.ConnectPhoneDialog,
    })),
);

/** Mounts dialogs on their first request and keeps them mounted afterwards, so closing still animates. */
function useEverRequested(requested: boolean) {
    const [ever, setEver] = useState(requested);

    if (requested && !ever) {
        setEver(true);
    }

    return ever;
}

/** The phone-pairing dialog, opened from the sidebar's menu. */
export function DialogsHost({
    phoneOpen,
    onPhoneClose,
}: {
    phoneOpen: boolean;
    onPhoneClose: () => void;
}) {
    const phoneLoaded = useEverRequested(phoneOpen);

    return (
        <Suspense fallback={null}>
            {phoneLoaded && (
                <ConnectPhoneDialog open={phoneOpen} onClose={onPhoneClose} />
            )}
        </Suspense>
    );
}
