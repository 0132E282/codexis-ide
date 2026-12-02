import { lazy, Suspense, useState } from 'react';

const ConnectPhoneDialog = lazy(() =>
    import('@/components/shell/connect-phone-dialog').then((module) => ({
        default: module.ConnectPhoneDialog,
    })),
);

function useEverRequested(requested: boolean) {
    const [ever, setEver] = useState(requested);

    if (requested && !ever) {
        setEver(true);
    }

    return ever;
}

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
