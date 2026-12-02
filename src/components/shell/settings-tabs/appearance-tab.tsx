import {
    Download,
    FileText,
    Languages,
    Monitor,
    Moon,
    Palette,
    Sun,
    Trash2,
    Type,
    Upload,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    IconSelect,
    NumberStepper,
    SettingsCard,
    SettingsHeading,
    SettingsRow,
} from '@/components/shell/settings-tabs/settings-layout';
import { TypographyPreview } from '@/components/shell/settings-tabs/typography-preview';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
    EDITOR_FONT_LABELS,
    pickEditorTypography,
} from '@/lib/editor-typography';
import { LANGUAGES, setLanguage, t, useLanguage } from '@/lib/i18n';
import { errorText } from '@/lib/ide';
import { ideCustomThemes } from '@/lib/ide-custom-themes';
import type { CustomTheme } from '@/lib/ide-custom-themes';
import {
    EDITOR_FONT_FAMILIES,
    EDITOR_FONT_WEIGHTS,
    EDITOR_LETTER_SPACING_STEP,
    EDITOR_LINE_HEIGHT_STEP,
    MARKDOWN_STYLES,
    MAX_EDITOR_FONT_SIZE,
    MAX_EDITOR_LETTER_SPACING,
    MAX_EDITOR_LINE_HEIGHT,
    MIN_EDITOR_FONT_SIZE,
    MIN_EDITOR_LETTER_SPACING,
    MIN_EDITOR_LINE_HEIGHT,
    ideSettings,
} from '@/lib/ide-settings';
import type {
    ChatSettings,
    EditorFontFamily,
    EditorFontWeight,
    MarkdownStyle,
} from '@/lib/ide-settings';
import {
    setAppearance,
    setCodeColors,
    setCustomTheme,
    useThemeState,
    type Appearance,
    type CodeColors,
} from '@/lib/system-theme';

const APPEARANCES: { value: Appearance; label: string; icon: LucideIcon }[] = [
    { value: 'system', label: 'advanced_tab.appearance_system', icon: Monitor },
    { value: 'light', label: 'advanced_tab.appearance_light', icon: Sun },
    { value: 'dark', label: 'advanced_tab.appearance_dark', icon: Moon },
];

const CODE_COLORS: { value: CodeColors; label: string }[] = [
    { value: 'auto', label: 'advanced_tab.code_colors_auto' },
    { value: 'light', label: 'advanced_tab.appearance_light' },
    { value: 'dark', label: 'advanced_tab.appearance_dark' },
    { value: 'light-colorblind', label: 'advanced_tab.code_colors_light_cb' },
    { value: 'dark-colorblind', label: 'advanced_tab.code_colors_dark_cb' },
];

const CUSTOM_PREFIX = 'custom:';

const FONT_WEIGHT_LABELS: Record<EditorFontWeight, string> = {
    300: 'editor_typography.weight_light',
    400: 'editor_typography.weight_regular',
    500: 'editor_typography.weight_medium',
    600: 'editor_typography.weight_semibold',
    700: 'editor_typography.weight_bold',
};

const MARKDOWN_STYLE_LABELS: Record<MarkdownStyle, string> = {
    github: 'appearance_tab.markdown_github',
    compact: 'appearance_tab.markdown_compact',
    document: 'appearance_tab.markdown_document',
};

/** A label above a control, for the typography grid. */
function GridField({
    label,
    htmlFor,
    children,
}: {
    label: string;
    htmlFor: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor={htmlFor} className="text-sm font-semibold">
                {label}
            </Label>
            {children}
        </div>
    );
}

/** Settings section "Appearance": theme (built-in or imported), language, Markdown style, and the code editor's colors and typography with one preview. The theme, the language and the code colors apply and are kept at once; the rest waits for Save. */
export function AppearanceTab({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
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
        // * The settings file is where the choice is kept; the browser storage only speeds up the first paint.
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

    return (
        <div className="flex flex-col gap-4">
            <SettingsCard>
                <SettingsRow
                    label={t('appearance_tab.theme')}
                    hint={t('appearance_tab.theme_hint')}
                    htmlFor="settings-theme"
                >
                    <IconSelect
                        id="settings-theme"
                        icon={ThemeIcon}
                        value={themeValue}
                        onChange={chooseTheme}
                    >
                        {APPEARANCES.map((option) => (
                            <option key={option.value} value={option.value}>
                                {t(option.label)}
                            </option>
                        ))}
                        {themes.length > 0 && (
                            <optgroup label={t('appearance_tab.custom_themes')}>
                                {themes.map((theme) => (
                                    <option
                                        key={theme.id}
                                        value={`${CUSTOM_PREFIX}${theme.id}`}
                                    >
                                        {theme.name}
                                    </option>
                                ))}
                            </optgroup>
                        )}
                    </IconSelect>
                </SettingsRow>
                <SettingsRow
                    label={t('appearance_tab.custom_themes')}
                    hint={t('appearance_tab.custom_themes_hint')}
                    below={
                        (themes.length > 0 ||
                            themeError !== null ||
                            themeStatus !== null) && (
                            <div className="flex flex-col gap-2">
                                {themeError !== null && (
                                    <p
                                        role="alert"
                                        className="text-sm text-destructive"
                                    >
                                        {themeError}
                                    </p>
                                )}
                                {themeStatus !== null && (
                                    <p
                                        role="status"
                                        className="text-sm text-muted-foreground"
                                    >
                                        {themeStatus}
                                    </p>
                                )}
                                {themes.length > 0 && (
                                    <ul
                                        aria-label={t(
                                            'appearance_tab.imported_themes',
                                        )}
                                        className="flex flex-col divide-y rounded-md border"
                                    >
                                        {themes.map((theme) => (
                                            <li
                                                key={theme.id}
                                                className="flex items-center gap-3 px-3 py-2 text-sm"
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0 rounded-full border"
                                                    style={{
                                                        background:
                                                            theme.colors
                                                                .primary ??
                                                            theme.colors
                                                                .background,
                                                    }}
                                                />
                                                <span className="min-w-0 flex-1 truncate">
                                                    {theme.name}
                                                </span>
                                                <span className="text-xs text-muted-foreground">
                                                    {t(
                                                        theme.appearance ===
                                                            'dark'
                                                            ? 'advanced_tab.appearance_dark'
                                                            : 'advanced_tab.appearance_light',
                                                    )}
                                                </span>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    disabled={themeBusy}
                                                    aria-label={t(
                                                        'appearance_tab.remove_theme',
                                                        { name: theme.name },
                                                    )}
                                                    title={t(
                                                        'appearance_tab.remove_theme',
                                                        { name: theme.name },
                                                    )}
                                                    onClick={() =>
                                                        void removeTheme(theme)
                                                    }
                                                >
                                                    <Trash2 aria-hidden="true" />
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )
                    }
                >
                    <Button
                        id="settings-custom-themes"
                        type="button"
                        variant="outline"
                        disabled={themeBusy}
                        onClick={() => void downloadStarter()}
                    >
                        <Download aria-hidden="true" />
                        {t('appearance_tab.download_starter')}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={themeBusy}
                        onClick={() => void importTheme()}
                    >
                        <Upload aria-hidden="true" />
                        {t('appearance_tab.import')}
                    </Button>
                </SettingsRow>
                <SettingsRow
                    label={t('advanced_tab.language')}
                    hint={t('advanced_tab.display_language_of_the')}
                    htmlFor="settings-language"
                >
                    <IconSelect
                        id="settings-language"
                        icon={Languages}
                        value={language}
                        onChange={(value) => {
                            const next = LANGUAGES.find(
                                (option) => option.value === value,
                            );

                            if (next === undefined) {
                                return;
                            }

                            setLanguage(next.value);
                            keepTheme({ language: next.value });
                        }}
                    >
                        {LANGUAGES.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </IconSelect>
                </SettingsRow>
                <SettingsRow
                    label={t('appearance_tab.markdown_style')}
                    hint={t('appearance_tab.markdown_style_hint')}
                    htmlFor="settings-markdown-style"
                >
                    <IconSelect
                        id="settings-markdown-style"
                        icon={FileText}
                        value={settings.markdownStyle || 'github'}
                        onChange={(value) => {
                            const next = MARKDOWN_STYLES.find(
                                (style) => style === value,
                            );

                            if (next !== undefined) {
                                onChange({ ...settings, markdownStyle: next });
                            }
                        }}
                    >
                        {MARKDOWN_STYLES.map((style) => (
                            <option key={style} value={style}>
                                {t(MARKDOWN_STYLE_LABELS[style])}
                            </option>
                        ))}
                    </IconSelect>
                </SettingsRow>
            </SettingsCard>
            {keepError !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {keepError}
                </p>
            )}
            <SettingsHeading>{t('editor_typography.heading')}</SettingsHeading>
            <SettingsCard>
                <div className="grid gap-6 p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                    <div className="flex min-w-0 flex-col gap-4">
                        <div>
                            <p className="text-base font-semibold">
                                {t('editor_typography.title')}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {t('editor_typography.hint')}
                            </p>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="min-w-0 sm:col-span-2">
                                <GridField
                                    label={t('advanced_tab.code_colors')}
                                    htmlFor="settings-code-colors"
                                >
                                    <IconSelect
                                        id="settings-code-colors"
                                        icon={Palette}
                                        value={codeColors}
                                        onChange={(value) => {
                                            const next = CODE_COLORS.find(
                                                (option) =>
                                                    option.value === value,
                                            );

                                            if (next === undefined) {
                                                return;
                                            }

                                            setCodeColors(next.value);
                                            keepTheme({
                                                codeColors: next.value,
                                            });
                                        }}
                                    >
                                        {CODE_COLORS.map((option) => (
                                            <option
                                                key={option.value}
                                                value={option.value}
                                            >
                                                {t(option.label)}
                                            </option>
                                        ))}
                                    </IconSelect>
                                    <p className="text-sm text-muted-foreground">
                                        {t('advanced_tab.code_colors_hint')}
                                    </p>
                                </GridField>
                            </div>
                            <GridField
                                label={t('editor_typography.font_family')}
                                htmlFor="settings-editor-font-family"
                            >
                                <IconSelect
                                    id="settings-editor-font-family"
                                    icon={Type}
                                    value={
                                        settings.editorFontFamily || 'system'
                                    }
                                    onChange={(value) => {
                                        const next = EDITOR_FONT_FAMILIES.find(
                                            (family) => family === value,
                                        );

                                        if (next !== undefined) {
                                            onChange({
                                                ...settings,
                                                editorFontFamily: next,
                                            });
                                        }
                                    }}
                                >
                                    {EDITOR_FONT_FAMILIES.map(
                                        (family: EditorFontFamily) => (
                                            <option key={family} value={family}>
                                                {family === 'system'
                                                    ? t(
                                                          EDITOR_FONT_LABELS[
                                                              family
                                                          ],
                                                      )
                                                    : EDITOR_FONT_LABELS[
                                                          family
                                                      ]}
                                            </option>
                                        ),
                                    )}
                                </IconSelect>
                            </GridField>
                            <GridField
                                label={t('editor_typography.font_size')}
                                htmlFor="settings-editor-font-size"
                            >
                                <NumberStepper
                                    id="settings-editor-font-size"
                                    value={settings.editorFontSize}
                                    min={MIN_EDITOR_FONT_SIZE}
                                    max={MAX_EDITOR_FONT_SIZE}
                                    step={1}
                                    unit="px"
                                    onChange={(value) =>
                                        onChange({
                                            ...settings,
                                            editorFontSize: value,
                                        })
                                    }
                                />
                            </GridField>
                            <GridField
                                label={t('editor_typography.line_height')}
                                htmlFor="settings-editor-line-height"
                            >
                                <NumberStepper
                                    id="settings-editor-line-height"
                                    value={settings.editorLineHeight}
                                    min={MIN_EDITOR_LINE_HEIGHT}
                                    max={MAX_EDITOR_LINE_HEIGHT}
                                    step={EDITOR_LINE_HEIGHT_STEP}
                                    decimals={2}
                                    onChange={(value) =>
                                        onChange({
                                            ...settings,
                                            editorLineHeight: value,
                                        })
                                    }
                                />
                            </GridField>
                            <GridField
                                label={t('editor_typography.letter_spacing')}
                                htmlFor="settings-editor-letter-spacing"
                            >
                                <NumberStepper
                                    id="settings-editor-letter-spacing"
                                    value={settings.editorLetterSpacing}
                                    min={MIN_EDITOR_LETTER_SPACING}
                                    max={MAX_EDITOR_LETTER_SPACING}
                                    step={EDITOR_LETTER_SPACING_STEP}
                                    decimals={1}
                                    unit="px"
                                    onChange={(value) =>
                                        onChange({
                                            ...settings,
                                            editorLetterSpacing: value,
                                        })
                                    }
                                />
                            </GridField>
                            <GridField
                                label={t('editor_typography.font_weight')}
                                htmlFor="settings-editor-font-weight"
                            >
                                <IconSelect
                                    id="settings-editor-font-weight"
                                    value={String(settings.editorFontWeight)}
                                    onChange={(value) => {
                                        const next = EDITOR_FONT_WEIGHTS.find(
                                            (weight) =>
                                                String(weight) === value,
                                        );

                                        if (next !== undefined) {
                                            onChange({
                                                ...settings,
                                                editorFontWeight: next,
                                            });
                                        }
                                    }}
                                >
                                    {EDITOR_FONT_WEIGHTS.map((weight) => (
                                        <option key={weight} value={weight}>
                                            {t(FONT_WEIGHT_LABELS[weight])} (
                                            {weight})
                                        </option>
                                    ))}
                                </IconSelect>
                            </GridField>
                            <div className="flex min-w-0 items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <Label
                                        htmlFor="settings-editor-ligatures"
                                        className="text-sm font-semibold"
                                    >
                                        {t('editor_typography.ligatures')}
                                    </Label>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                        {t('editor_typography.ligatures_hint')}
                                    </p>
                                </div>
                                <Switch
                                    id="settings-editor-ligatures"
                                    checked={settings.editorLigatures}
                                    onCheckedChange={(checked) =>
                                        onChange({
                                            ...settings,
                                            editorLigatures: checked,
                                        })
                                    }
                                />
                            </div>
                        </div>
                    </div>
                    <TypographyPreview typography={typography} />
                </div>
            </SettingsCard>
        </div>
    );
}
