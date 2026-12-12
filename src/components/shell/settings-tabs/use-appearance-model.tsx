import { Monitor, Palette } from 'lucide-react';

import { useEffect, useState } from 'react';

import { pickEditorTypography } from '@/lib/editor-typography';

import { t, useLanguage } from '@/lib/i18n';

import { errorText } from '@/lib/ide';

import { ideCustomThemes } from '@/lib/ide-custom-themes';

import type { CustomTheme } from '@/lib/ide-custom-themes';

import { ideSettings } from '@/lib/ide-settings';

import type { ChatSettings } from '@/lib/ide-settings';

import {
    setAppearance,
    setCustomTheme,
    useThemeState,
} from '@/lib/system-theme';
import {
    APPEARANCES,
    CUSTOM_PREFIX,
    type AppearanceTab,
} from './appearance-tab';

export function useAppearanceModel({
    settings,
    onChange,
}: Parameters<typeof AppearanceTab>[0]) {
    const language = useLanguage();
    const { appearance, codeColors, customTheme } = useThemeState();
    const [themes, setThemes] = useState<CustomTheme[]>([]);
    const [themeError, setThemeError] = useState<string | null>(null);
    const [themeStatus, setThemeStatus] = useState<string | null>(null);
    const [themeBusy, setThemeBusy] = useState(false);
    const [keepError, setKeepError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        ideCustomThemes
            .list()
            .then((list) => {
                if (!cancelled) {
                    setThemes(list);
                }
            })
            .catch((caught: unknown) => {
                if (!cancelled) {
                    setThemeError(errorText(caught));
                }
            });

        return () => {
            cancelled = true;
        };
    }, []);

    const keepTheme = (changes: Partial<ChatSettings>) => {
        onChange({ ...settings, ...changes });
        setKeepError(null);
        void ideSettings
            .update(changes)
            .catch((caught: unknown) => setKeepError(errorText(caught)));
    };

    const chooseTheme = (value: string) => {
        setThemeError(null);
        setThemeStatus(null);

        if (value.startsWith(CUSTOM_PREFIX)) {
            const theme = themes.find(
                (item) => item.id === value.slice(CUSTOM_PREFIX.length),
            );

            if (theme === undefined) {
                return;
            }

            setAppearance(theme.appearance);
            setCustomTheme(theme);
            keepTheme({ appearance: theme.appearance, customTheme: theme.id });

            return;
        }

        const next = APPEARANCES.find((option) => option.value === value);

        if (next === undefined) {
            return;
        }

        setCustomTheme(null);
        setAppearance(next.value);
        keepTheme({ appearance: next.value, customTheme: '' });
    };

    const runThemeAction = async (action: () => Promise<void>) => {
        setThemeBusy(true);
        setThemeError(null);
        setThemeStatus(null);

        try {
            await action();
        } catch (caught) {
            setThemeError(errorText(caught));
        } finally {
            setThemeBusy(false);
        }
    };

    const downloadStarter = () =>
        runThemeAction(async () => {
            if (await ideCustomThemes.downloadStarter()) {
                setThemeStatus(t('appearance_tab.starter_saved'));
            }
        });

    const importTheme = () =>
        runThemeAction(async () => {
            const imported = await ideCustomThemes.import();

            if (imported === null) {
                return;
            }

            setThemes(await ideCustomThemes.list());
            setThemeStatus(
                t('appearance_tab.theme_imported', { name: imported.name }),
            );
        });

    const removeTheme = (theme: CustomTheme) =>
        runThemeAction(async () => {
            await ideCustomThemes.remove(theme.id);
            setThemes((current) =>
                current.filter((item) => item.id !== theme.id),
            );

            if (customTheme?.id === theme.id) {
                setCustomTheme(null);
                keepTheme({ customTheme: '' });
            }
        });

    const themeValue =
        customTheme === null ? appearance : `${CUSTOM_PREFIX}${customTheme.id}`;
    const ThemeIcon =
        customTheme === null
            ? (APPEARANCES.find((option) => option.value === appearance)
                  ?.icon ?? Monitor)
            : Palette;
    const typography = pickEditorTypography(settings);
    return {
        language,
        appearance,
        codeColors,
        themes,
        themeError,
        themeStatus,
        themeBusy,
        keepError,
        keepTheme,
        chooseTheme,
        downloadStarter,
        importTheme,
        removeTheme,
        themeValue,
        ThemeIcon,
        typography,
    };
}
