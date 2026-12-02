import { useEffect, useState } from 'react';
import {
    ideSettings,
    SETTINGS_SAVED_EVENT,
    type ChatSettings,
} from '@/lib/ide-settings';

/** Whether the sidebar shows the Claude and Codex limit rings; follows the settings as soon as they are saved. */
export function useShowQuotaRings(): boolean {
    const [isShown, setIsShown] = useState(true);

    useEffect(() => {
        let cancelled = false;
        const onSaved = (event: Event) =>
            setIsShown(
                (event as CustomEvent<ChatSettings>).detail.showQuotaRings,
            );

        ideSettings
            .get()
            .then(
                (settings) => !cancelled && setIsShown(settings.showQuotaRings),
            )
            // * Unreadable settings keep the default: the rings stay.
            .catch(() => undefined);
        window.addEventListener(SETTINGS_SAVED_EVENT, onSaved);

        return () => {
            cancelled = true;
            window.removeEventListener(SETTINGS_SAVED_EVENT, onSaved);
        };
    }, []);

    return isShown;
}
