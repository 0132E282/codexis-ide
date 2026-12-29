import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'codexis.files-closed';

function readSaved() {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

let isKeptClosed = readSaved();
const listeners = new Set<() => void>();

export function setFilesClosed(isClosed: boolean) {
    try {
        localStorage.setItem(STORAGE_KEY, String(isClosed));
    } catch {
        // * Storage full or blocked: the choice still holds for this run.
    }

    if (!isClosed && isKeptClosed) {
        isKeptClosed = false;
        listeners.forEach((listener) => listener());
    }
}

function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

/** True when the files were closed before the app was reopened and nothing has opened them since. */
export const useFilesKeptClosed = () =>
    useSyncExternalStore(subscribe, () => isKeptClosed);
