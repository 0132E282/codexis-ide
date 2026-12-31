import { useSyncExternalStore } from 'react';
import { defaultChatSettings } from '@/lib/ide-settings';
import { store } from '@/store';
import { editorTypographyChanged } from '@/store/editor-typography-slice';
import type {
    ChatSettings,
    EditorFontFamily,
    MarkdownStyle,
} from '@/lib/ide-settings';

/** The settings that shape the text of the code editor. */
export type EditorTypography = Pick<
    ChatSettings,
    | 'editorFontFamily'
    | 'editorFontSize'
    | 'editorLineHeight'
    | 'editorLetterSpacing'
    | 'editorFontWeight'
    | 'editorLigatures'
>;

// * Only names of fonts installed on the machine: nothing is bundled, so each stack ends in the system monospace font.
const FONT_STACKS: Record<EditorFontFamily, string> = {
    system: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    'jetbrains-mono': "'JetBrains Mono', ui-monospace, monospace",
    'fira-code': "'Fira Code', ui-monospace, monospace",
    'cascadia-code': "'Cascadia Code', ui-monospace, monospace",
    'open-mono': "'OpenMono', 'Open Mono', ui-monospace, monospace",
    'sf-mono': "'SF Mono', ui-monospace, monospace",
    menlo: 'Menlo, ui-monospace, monospace',
    consolas: 'Consolas, ui-monospace, monospace',
};

export const EDITOR_FONT_LABELS: Record<EditorFontFamily, string> = {
    system: 'editor_typography.font_system',
    'jetbrains-mono': 'JetBrains Mono',
    'fira-code': 'Fira Code',
    'cascadia-code': 'Cascadia Code',
    'open-mono': 'OpenMono',
    'sf-mono': 'SF Mono',
    menlo: 'Menlo',
    consolas: 'Consolas',
};

export function editorFontStack(family: EditorFontFamily | ''): string {
    return FONT_STACKS[family === '' ? 'system' : family];
}

/** Row height in pixels, as the editor draws it (it rounds too). */
export function editorLineHeightPixels(typography: EditorTypography): number {
    return Math.round(typography.editorFontSize * typography.editorLineHeight);
}

/** Monaco options of the typography; the defaults give the look the editor always had. */
export function editorMonacoOptions(typography: EditorTypography) {
    return {
        fontFamily: editorFontStack(typography.editorFontFamily),
        fontSize: typography.editorFontSize,
        lineHeight: editorLineHeightPixels(typography),
        letterSpacing: typography.editorLetterSpacing,
        fontWeight: String(typography.editorFontWeight),
        fontLigatures: typography.editorLigatures,
    };
}

export function pickEditorTypography(settings: ChatSettings): EditorTypography {
    return {
        editorFontFamily: settings.editorFontFamily,
        editorFontSize: settings.editorFontSize,
        editorLineHeight: settings.editorLineHeight,
        editorLetterSpacing: settings.editorLetterSpacing,
        editorFontWeight: settings.editorFontWeight,
        editorLigatures: settings.editorLigatures,
    };
}

const DEFAULT_TYPOGRAPHY = pickEditorTypography(defaultChatSettings);

const getTypography = (): EditorTypography =>
    store.getState().editorTypography.value ?? DEFAULT_TYPOGRAPHY;

const sameTypography = (left: EditorTypography, right: EditorTypography) =>
    (Object.keys(left) as (keyof EditorTypography)[]).every(
        (key) => left[key] === right[key],
    );

/** Applies saved settings to every open editor; nothing re-renders when the typography did not change. */
export function setEditorTypography(settings: ChatSettings) {
    const next = pickEditorTypography(settings);

    if (sameTypography(getTypography(), next)) {
        return;
    }

    store.dispatch(editorTypographyChanged(next));
}

/** The saved editor typography; the component re-renders when it changes. */
export function useEditorTypography(): EditorTypography {
    return useSyncExternalStore(store.subscribe, getTypography);
}

/** The Markdown look is a page-wide attribute that the `.pm-markdown` styles in `app.css` follow. */
export function setMarkdownStyle(style: MarkdownStyle | '') {
    document.documentElement.dataset.markdownStyle =
        style === '' ? 'github' : style;
}
