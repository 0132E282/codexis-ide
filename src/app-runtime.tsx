import { lazy } from 'react';

export const SettingsPage = lazy(() =>
    import('@/components/shell/settings-dialog').then((module) => ({
        default: module.SettingsPage,
    })),
);

export const ExtensionsPage = lazy(() =>
    import('@/components/shell/extensions-page').then((module) => ({
        default: module.ExtensionsPage,
    })),
);

export const UsagePage = lazy(() =>
    import('@/components/shell/usage-page').then((module) => ({
        default: module.UsagePage,
    })),
);

// * Requests to the editor (close, keep, reveal) carry a new id each, so the same file asked twice is acted on twice.
export let requestCounter = 0;

export const nextRequestId = () => ++requestCounter;

// * The pane id of a new chat not saved yet (conversation ids start at 1, tab panes are negative).
export const NEW_CHAT_PANE = 0;
