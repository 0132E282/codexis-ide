import { CODE_PALETTES, type CodePalette } from '@/lib/code-palettes';
import {
    editorFontStack,
    editorLineHeightPixels,
    type EditorTypography,
} from '@/lib/editor-typography';
import { t } from '@/lib/i18n';
import { resolveCodeScheme, useThemeState } from '@/lib/system-theme';

type Kind = keyof Pick<
    CodePalette,
    'keyword' | 'function' | 'type' | 'variable' | 'attribute' | 'delimiter'
>;

// * A short Rust sample, split into the kinds of token the editor colors differently.
const SAMPLE: { kind?: Kind; text: string }[][] = [
    [
        { kind: 'keyword', text: 'use' },
        { text: ' std::collections::' },
        { kind: 'type', text: 'HashMap' },
        { text: ';' },
    ],
    [],
    [{ kind: 'attribute', text: '#[derive(Debug, Clone)]' }],
    [
        { kind: 'keyword', text: 'struct' },
        { text: ' ' },
        { kind: 'type', text: 'User' },
        { text: ' {' },
    ],
    [
        { text: '    ' },
        { kind: 'variable', text: 'id' },
        { text: ': ' },
        { kind: 'type', text: 'u64' },
        { text: ',' },
    ],
    [
        { text: '    ' },
        { kind: 'variable', text: 'name' },
        { text: ': ' },
        { kind: 'type', text: 'String' },
        { text: ',' },
    ],
    [{ text: '}' }],
    [],
    [
        { kind: 'keyword', text: 'fn' },
        { text: ' ' },
        { kind: 'function', text: 'find_user' },
        { text: '(' },
        { kind: 'variable', text: 'users' },
        { text: ': &' },
        { kind: 'type', text: 'HashMap' },
        { text: '<' },
        { kind: 'type', text: 'u64' },
        { text: ', ' },
        { kind: 'type', text: 'User' },
        { text: '>, ' },
        { kind: 'variable', text: 'id' },
        { text: ': ' },
        { kind: 'type', text: 'u64' },
        { text: ') -> ' },
        { kind: 'type', text: 'Option' },
        { text: '<&' },
        { kind: 'type', text: 'User' },
        { text: '> {' },
    ],
    [
        { text: '    ' },
        { kind: 'variable', text: 'users' },
        { text: '.' },
        { kind: 'function', text: 'get' },
        { text: '(&' },
        { kind: 'variable', text: 'id' },
        { text: ')' },
    ],
    [{ text: '}' }],
];

/** Rust sample drawn with the typography being edited and the code colors in use, so a choice can be judged before it is saved. */
export function TypographyPreview({
    typography,
}: {
    typography: EditorTypography;
}) {
    // * Read again when the look or the code colors change.
    useThemeState();

    const palette = CODE_PALETTES[resolveCodeScheme()];
    const lineHeight = `${editorLineHeightPixels(typography)}px`;
    const textStyle = {
        fontFamily: editorFontStack(typography.editorFontFamily),
        fontSize: `${typography.editorFontSize}px`,
        fontWeight: typography.editorFontWeight,
        letterSpacing: `${typography.editorLetterSpacing}px`,
        lineHeight,
        fontVariantLigatures: typography.editorLigatures
            ? ('normal' as const)
            : ('none' as const),
    };

    return (
        <figure className="flex min-w-0 flex-col overflow-hidden rounded-md border bg-background">
            <figcaption className="border-b px-4 py-2 text-sm font-medium">
                {t('editor_typography.preview')}
            </figcaption>
            <div
                aria-hidden="true"
                className="flex overflow-x-auto py-3"
                style={textStyle}
            >
                <div
                    className="shrink-0 pr-4 pl-4 text-right select-none"
                    style={{ color: palette.lineNumber }}
                >
                    {SAMPLE.map((_, row) => (
                        <div key={row}>{row + 1}</div>
                    ))}
                </div>
                <pre
                    className="pr-4"
                    style={{ ...textStyle, color: palette.delimiter }}
                >
                    {SAMPLE.map((line, row) => (
                        <div key={row}>
                            {line.length === 0
                                ? ' '
                                : line.map((part, column) => (
                                      <span
                                          key={column}
                                          style={
                                              part.kind === undefined
                                                  ? undefined
                                                  : {
                                                        color: palette[
                                                            part.kind
                                                        ],
                                                    }
                                          }
                                      >
                                          {part.text}
                                      </span>
                                  ))}
                        </div>
                    ))}
                </pre>
            </div>
        </figure>
    );
}
