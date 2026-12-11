import type { AssistantIdentity } from '@/components/ai-chat/assistant-avatar';
import { AssistantAvatar } from '@/components/ai-chat/assistant-avatar';
import type { InlineAnswer } from '@/components/ai-chat/inline-ask';
import { languageOf, monacoTheme } from '@/components/ai-chat/monaco-setup';
import type {
    CursorStore,
    EditorOptions,
} from '@/components/code-viewer/types/editor';
import { rememberEditorCopy } from '@/lib/editor-copy';
import { t } from '@/lib/i18n';
import type { GitBlameLine } from '@/lib/ide';
import type { AiChatActivityStep } from '@/types';
import { Editor } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import { createRoot } from 'react-dom/client';
import { useMonacoEditorModel } from './use-monaco-editor-model';

export const noopOpen = () => {};

/** * Monaco editor for one file (loaded lazily by the code viewer): read-only unless `onChange` is given, then Cmd/Ctrl+S calls `onSave`. */
export default function MonacoCode({
    path,
    value,
    onChange,
    onSave,
    onAsk,
    onInlineAsk,
    assistant,
    askTrigger,
    baseline,
    boxHost,
    revealLine,
    blame,
    editorOptions,
    cursorStore,
    languageServer,
}: {
    path: string;
    value: string;
    /** * The project's language servers: `root` of the project and where a definition in another file opens (the viewer jumps there). */
    languageServer?: {
        root: string | null;
        onOpenDefinition: (path: string, line: number, column: number) => void;
    };
    /** * Git blame of the file: the line the caret is on shows its author, time and subject (null: nothing shown). */
    blame?: GitBlameLine[] | null;
    /** * The options menu's choices: wrap, guides, whitespace, scroll past end, tab size, Tab key. */
    editorOptions?: EditorOptions;
    /** * Receives the caret's line, column and selection size (the viewer's cursor label reads it). */
    cursorStore?: CursorStore;
    /** * Scrolls the editor to this line once (the id makes the same line scroll again): where the AI changed the file. */
    revealLine?: { line: number; count: number; id: number } | null;
    onChange?: (value: string) => void;
    onSave?: () => void;
    /** * The file as it is in git HEAD: lines that differ get a mark in the margin. */
    baseline?: string | null;
    /** * Adds "Chat với AI" to the right-click menu: called with the selected lines. */
    onAsk?: (selection: {
        startLine: number;
        endLine: number;
        text: string;
    }) => void;
    /** * Name and avatar shown on the answers of the comment box. */
    assistant?: AssistantIdentity;
    /** * Element the comment boxes float in (over the editor and over a diff shown in its place); without it they are overlay widgets of the editor. */
    boxHost?: { current: HTMLElement | null };
    /** * Filled with a function that asks about the selection (the whole file when nothing is selected): the viewer's header button calls it. */
    askTrigger?: { current: (() => void) | null };
    /** * When set, "Chat với AI về đoạn này" opens a comment box under the lines and answers there, instead of calling onAsk. */
    onInlineAsk?: (
        selection: { startLine: number; endLine: number; text: string },
        question: string,
        conversation: string | null,
        signal: AbortSignal,
        onStep: (step: AiChatActivityStep) => void,
        files: File[],
    ) => Promise<InlineAnswer>;
}) {
    const {
        saveRef,
        pathRef,
        askRef,
        inlineRef,
        syncHintRef,
        assistantRef,
        monacoRef,
        setInstance,
        serverDialog,
        askSelection,
        monacoOptions,
    } = useMonacoEditorModel({
        path,
        value,
        onChange,
        onSave,
        onAsk,
        onInlineAsk,
        assistant,
        askTrigger,
        baseline,
        boxHost,
        revealLine,
        blame,
        editorOptions,
        cursorStore,
        languageServer,
    });

    return (
        <>
            {serverDialog}
            <Editor
                path={path}
                value={value}
                language={languageOf(path)}
                theme={monacoTheme()}
                loading={
                    <p className="m-4 text-sm text-muted-foreground">
                        {t('common.loading')}
                    </p>
                }
                onChange={(next) => onChange?.(next ?? '')}
                onMount={(editor, monaco) => {
                    monacoRef.current = monaco;
                    setInstance(editor);
                    // * Remembers what is copied, so pasting it into the chat sends `file:lines` and not the code.
                    editor.getDomNode()?.addEventListener(
                        'copy',
                        () => {
                            const selection = editor.getSelection();
                            const text =
                                selection === null || selection.isEmpty()
                                    ? ''
                                    : (editor
                                          .getModel()
                                          ?.getValueInRange(selection) ?? '');

                            if (selection !== null && text !== '') {
                                rememberEditorCopy(
                                    pathRef.current,
                                    selection.startLineNumber,
                                    selection.endLineNumber,
                                    text,
                                );
                            }
                        },
                        true,
                    );
                    // * The assistant's avatar by a selection: a click asks about the selected lines (like Cmd+L).
                    const hint = document.createElement('div');
                    const hintRoot = createRoot(hint);
                    const hintWidget: editor.IContentWidget = {
                        getId: () => 'pm.ask-hint',
                        getDomNode: () => hint,
                        getPosition: () => {
                            const range = editor.getSelection();

                            return range === null || range.isEmpty()
                                ? null
                                : {
                                      position: range.getEndPosition(),
                                      preference: [
                                          monaco.editor
                                              .ContentWidgetPositionPreference
                                              .BELOW,
                                          monaco.editor
                                              .ContentWidgetPositionPreference
                                              .ABOVE,
                                      ],
                                  };
                        },
                    };
                    let hintShown = false;
                    const syncHint = () => {
                        const range = editor.getSelection();
                        const wanted =
                            range !== null &&
                            !range.isEmpty() &&
                            (inlineRef.current !== undefined ||
                                askRef.current !== undefined);

                        if (wanted && !hintShown) {
                            hintRoot.render(
                                <button
                                    type="button"
                                    title={t('monaco_code.ask_ai_about_this')}
                                    aria-label={t(
                                        'monaco_code.ask_ai_about_this2',
                                    )}
                                    // * The editor must not see the press: it would drop the selection before the click.
                                    onMouseDown={(event) =>
                                        event.preventDefault()
                                    }
                                    onClick={() => askSelection(editor)}
                                    className="ml-2 flex rounded-full shadow-md ring-2 ring-background transition-transform hover:scale-110 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    <AssistantAvatar
                                        {...(assistantRef.current ?? {})}
                                        className="size-6"
                                    />
                                </button>,
                            );
                            editor.addContentWidget(hintWidget);
                            hintShown = true;
                        } else if (wanted) {
                            editor.layoutContentWidget(hintWidget);
                        } else if (hintShown) {
                            editor.removeContentWidget(hintWidget);
                            hintShown = false;
                        }
                    };

                    editor.onDidChangeCursorSelection(syncHint);
                    syncHintRef.current = syncHint;
                    // * The avatar's React tree goes with the editor (not inside this call: React may be rendering).
                    editor.onDidDispose(() => {
                        syncHintRef.current = () => {};
                        queueMicrotask(() => hintRoot.unmount());
                    });

                    if (askTrigger) {
                        askTrigger.current = () => askSelection(editor);
                    }
                    editor.addCommand(
                        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
                        () => saveRef.current?.(),
                    );
                    editor.addAction({
                        id: 'pm.chat-about-selection',
                        label: t('monaco_code.chat_with_ai_about'),
                        // * Cmd+L (Ctrl+L), like Cursor; the context menu shows it next to the label.
                        keybindings: [
                            monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyL,
                        ],
                        contextMenuGroupId: '9_cutcopypaste',
                        contextMenuOrder: 0,
                        precondition: 'editorHasSelection',
                        run: (instance) => askSelection(instance),
                    });
                }}
                options={monacoOptions}
            />
        </>
    );
}
