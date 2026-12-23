import { getCurrentWindow } from '@tauri-apps/api/window';
import { useSyncExternalStore } from 'react';
import type { CodeScheme } from '@/lib/code-palettes';
import type { CustomTheme } from '@/lib/ide-custom-themes';
import { store } from '@/store';
import {
    APPEARANCE_STORAGE_KEY,
    appearanceChanged,
    codeColorsChanged,
    customThemeChanged,
    themeRestored,
} from '@/store/theme-slice';
import type { Appearance, CodeColors, ThemeState } from '@/store/theme-slice';

export type { Appearance, CodeColors };

const query = window.matchMedia('(prefers-color-scheme: dark)');

const readState = (): ThemeState => store.getState().theme;

// * Variables the imported theme set on the page, so the next theme (or none) starts from the app's own colors.
let appliedVariables: string[] = [];

function applyCustomColors() {
    const style = document.documentElement.style;

    appliedVariables.forEach((name) => style.removeProperty(name));
    appliedVariables = Object.entries(
        readState().customTheme?.colors ?? {},
    ).map(([token, color]) => {
        const name = `--${token}`;

        style.setProperty(name, color);

        return name;
    });
}

function applyClass() {
    const { customTheme, appearance } = readState();
    const dark =
        customTheme !== null
            ? customTheme.appearance === 'dark'
            : appearance === 'system'
              ? query.matches
              : appearance === 'dark';

    document.documentElement.classList.toggle('dark', dark);
    applyCustomColors();

    // * The native title bar (the strip macOS draws over the window in fullscreen) follows the same look instead of the system's.
    try {
        getCurrentWindow()
            .setTheme(dark ? 'dark' : 'light')
            .catch(() => undefined);
    } catch {
        // * Not inside the app (a plain browser): there is no native window to colour.
    }
}

function notify() {
    applyClass();
}

/** * Applies the saved look and keeps the page's `dark` class in step with the system while the look is "system". */
export function startTheme(saved: Partial<ThemeState> = {}) {
    store.dispatch(themeRestored(saved));
    query.addEventListener('change', notify);
    notify();
}

export function setAppearance(appearance: Appearance) {
    store.dispatch(appearanceChanged(appearance));

    try {
        localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
    } catch {
        // * The look is only remembered for this run when storage is blocked.
    }

    notify();
}

/** * Lays an imported theme over the interface (null: back to the app's own colors). */
export function setCustomTheme(customTheme: CustomTheme | null) {
    store.dispatch(customThemeChanged(customTheme));
    notify();
}

export function setCodeColors(codeColors: CodeColors) {
    store.dispatch(codeColorsChanged(codeColors));
    notify();
}

export function getThemeState(): ThemeState {
    return readState();
}

/** * Calls `listener` whenever the look or the code colors change. */
export function subscribeTheme(listener: () => void) {
    let previous = readState();

    return store.subscribe(() => {
        const next = readState();

        if (next !== previous) {
            previous = next;
            listener();
        }
    });
}

/** * The current look and code colors; the component re-renders when they change. */
export function useThemeState(): ThemeState {
    return useSyncExternalStore(subscribeTheme, getThemeState);
}

/** * The color scheme the code is shown in now: the chosen one, or light/dark following the interface. */
export function resolveCodeScheme(): CodeScheme {
    const { codeColors } = readState();

    if (codeColors !== 'auto') {
        return codeColors;
    }

    return document.documentElement.classList.contains('dark')
        ? 'dark'
        : 'light';
}
