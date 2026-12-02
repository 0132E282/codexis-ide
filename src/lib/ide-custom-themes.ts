import { invoke } from '@/lib/invoke';

/** An imported color theme: CSS variables (without `--`) laid over its light or dark base. */
export type CustomTheme = {
    id: string;
    name: string;
    appearance: 'light' | 'dark';
    colors: Record<string, string>;
};

export const ideCustomThemes = {
    list: () => invoke<CustomTheme[]>('custom_themes_list'),
    /** Opens the file picker; null when the person cancels. Rejects with a translated reason when the file is not a valid theme. */
    import: () => invoke<CustomTheme | null>('custom_theme_import'),
    remove: (id: string) => invoke<void>('custom_theme_remove', { id }),
    /** Opens the save dialog and writes the starter theme; false when the person cancels. */
    downloadStarter: () => invoke<boolean>('custom_theme_download_starter'),
};
