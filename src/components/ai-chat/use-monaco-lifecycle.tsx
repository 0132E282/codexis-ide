import type { Monaco } from '@monaco-editor/react';

import type { editor } from 'monaco-editor';

import { useEffect, useRef, useState } from 'react';

import { lineChanges } from '@/lib/line-changes';

import type { Hunk } from '@/lib/line-changes';

import { revertEdit } from '@/components/ai-chat/hunk-revert';

import { t } from '@/lib/i18n';

import { useLanguageServer } from '@/components/code-viewer/hooks/use-language-server';

import { useEslint } from '@/components/code-viewer/hooks/use-eslint';

import { useBlameAnnotation } from '@/components/ai-chat/blame-annotation';

import { noopOpen } from './monaco-code';
import { type useMonacoEditorModel } from './use-monaco-editor-model';

export function useMonacoLifecycle({
    path,
    value,
    onChange,
    onSave,
    onAsk,
    onInlineAsk,
    assistant,
    baseline,
    revealLine,
    blame,
    cursorStore,
    languageServer,
}: Parameters<typeof useMonacoEditorModel>[0]) {
    const editable = onChange !== undefined;
    // * The editor outlives renders: its save command always calls the newest handler.
    const saveRef = useRef(onSave);

    saveRef.current = onSave;
    const pathRef = useRef(path);

    pathRef.current = path;
    const askRef = useRef(onAsk);

    askRef.current = onAsk;
    const inlineRef = useRef(onInlineAsk);

    inlineRef.current = onInlineAsk;
    // * The comment boxes open right now (several at once, each on its own lines).
    const openBoxes = useRef(new Set<() => void>());
    // * The lock of the box on screen: only one comment box exists at a time.
    const activeLock = useRef<{ current: boolean } | null>(null);
    // * Shows or hides the avatar by the selection (set once the editor is mounted).
    const syncHintRef = useRef<() => void>(() => {});
    const assistantRef = useRef(assistant);

    assistantRef.current = assistant;
    const monacoRef = useRef<Monaco | null>(null);
    const [instance, setInstance] =
        useState<editor.IStandaloneCodeEditor | null>(null);

    useBlameAnnotation(instance, blame ?? null);

    // * A new `value` for the same file (a formatted save, a disk refresh) is applied by the wrapper as an edit of the whole text, which moves the caret to the end: the caret, selection and scroll seen before it are put back.
    const lastValue = useRef(value);
    const lastView = useRef<{
        path: string;
        selection: ReturnType<editor.IStandaloneCodeEditor['getSelection']>;
        scrollTop: number;
        scrollLeft: number;
    } | null>(null);

    if (lastValue.current !== value) {
        lastValue.current = value;
        lastView.current =
            instance === null
                ? null
                : {
                      path,
                      selection: instance.getSelection(),
                      scrollTop: instance.getScrollTop(),
                      scrollLeft: instance.getScrollLeft(),
                  };
    }

    useEffect(() => {
        const view = lastView.current;

        lastView.current = null;

        if (
            instance === null ||
            !editable ||
            view === null ||
            view.path !== path ||
            instance.getValue() !== value
        ) {
            return;
        }

        if (view.selection !== null) {
            instance.setSelection(view.selection);
        }

        instance.setScrollPosition({
            scrollTop: view.scrollTop,
            scrollLeft: view.scrollLeft,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    // * ESLint underlines (editable local files only; a file the project cannot lint shows none).
    useEslint({
        instance: editable ? instance : null,
        root: languageServer?.root ?? null,
        path,
    });

    const { active: serverActive, dialog: serverDialog } = useLanguageServer({
        instance: editable ? instance : null,
        root: languageServer?.root ?? null,
        path,
        onOpenDefinition: languageServer?.onOpenDefinition ?? noopOpen,
    });

    // * The caret's place goes to the store at most once per frame; nothing here sets React state.
    useEffect(() => {
        if (instance === null || cursorStore === undefined) {
            return;
        }

        let frame = 0;
        const publish = () => {
            frame = 0;

            const position = instance.getPosition();
            const selection = instance.getSelection();
            const model = instance.getModel();

            if (position === null || model === null) {
                cursorStore.set(null);

                return;
            }

            cursorStore.set({
                line: position.lineNumber,
                column: position.column,
                selectedChars:
                    selection === null || selection.isEmpty()
                        ? 0
                        : model.getValueLengthInRange(selection),
                selectedLines:
                    selection === null || selection.isEmpty()
                        ? 0
                        : selection.endLineNumber -
                          selection.startLineNumber +
                          1,
            });
        };
        const schedule = () => {
            if (frame === 0) {
                frame = window.requestAnimationFrame(publish);
            }
        };
        const subscriptions = [
            instance.onDidChangeCursorPosition(schedule),
            instance.onDidChangeCursorSelection(schedule),
        ];

        publish();

        return () => {
            window.cancelAnimationFrame(frame);
            for (const subscription of subscriptions) {
                subscription.dispose();
            }
            cursorStore.set(null);
        };
    }, [instance, cursorStore]);

    useEffect(() => {
        if (
            instance === null ||
            revealLine === undefined ||
            revealLine === null
        ) {
            return;
        }

        let glow: ReturnType<
            typeof instance.createDecorationsCollection
        > | null = null;
        let glowTimer: number | undefined;

        // * A tick later, so the file text that just arrived is in the editor.
        const timer = window.setTimeout(() => {
            const line = Math.min(
                Math.max(1, revealLine.line),
                instance.getModel()?.getLineCount() ?? 1,
            );

            instance.revealLineInCenter(line);
            instance.setPosition({ lineNumber: line, column: 1 });

            // * The lines the AI wrote glow for a moment, so the eye finds them.
            glow = instance.createDecorationsCollection([
                {
                    range: {
                        startLineNumber: line,
                        startColumn: 1,
                        endLineNumber: Math.min(
                            line + Math.max(1, revealLine.count) - 1,
                            instance.getModel()?.getLineCount() ?? line,
                        ),
                        endColumn: 1,
                    },
                    options: { isWholeLine: true, className: 'pm-ai-glow' },
                },
            ]);

            glowTimer = window.setTimeout(() => glow?.clear(), 2600);
        }, 60);

        return () => {
            window.clearTimeout(timer);
            window.clearTimeout(glowTimer);
            glow?.clear();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instance, revealLine?.id, value.length > 0]);

    useEffect(() => {
        if (instance === null || baseline === undefined || baseline === null) {
            return;
        }

        const collection = instance.createDecorationsCollection();
        let timer: number | undefined;
        let hunks: Hunk[] = [];
        let popup: editor.IContentWidget | null = null;

        const closePopup = () => {
            if (popup !== null) {
                instance.removeContentWidget(popup);
                popup = null;
            }
        };

        // * Puts one block back as it is in git HEAD, as an ordinary edit (undo brings it back; the file is saved when the person saves).
        const revert = (hunk: Hunk) => {
            const model = instance.getModel();

            if (model === null) {
                return;
            }

            instance.executeEdits('pm-revert', [revertEdit(model, hunk)]);
            instance.pushUndoStop();
        };

        // * A click on a change mark in the margin offers to revert that block (like the git margin of an editor).
        const click = instance.onMouseDown((event) => {
            const monaco = monacoRef.current;

            closePopup();

            if (
                monaco === null ||
                event.target.type !==
                    monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS ||
                event.target.position === null
            ) {
                return;
            }

            const line = event.target.position.lineNumber;
            const total = instance.getModel()?.getLineCount() ?? 0;
            const hunk = hunks.find((item) =>
                item.count === 0
                    ? Math.min(item.start + 1, total) === line
                    : line > item.start && line <= item.start + item.count,
            );

            if (hunk === undefined) {
                return;
            }

            const node = document.createElement('button');

            node.type = 'button';
            node.className = 'pm-revert-pop';
            node.textContent = `\u21B6 ${t('monaco_code.undo_this_section')}`;
            node.onclick = () => {
                closePopup();
                revert(hunk);
            };
            popup = {
                getId: () => 'pm.revert-hunk',
                getDomNode: () => node,
                getPosition: () => ({
                    position: { lineNumber: line, column: 1 },
                    preference: [
                        monaco.editor.ContentWidgetPositionPreference.BELOW,
                    ],
                }),
            };
            instance.addContentWidget(popup);
        });

        const paint = () => {
            const changes = lineChanges(baseline, instance.getValue());

            hunks = changes.hunks;
            const rows = (
                lines: number[],
                className: string,
            ): editor.IModelDeltaDecoration[] =>
                lines.map((line) => ({
                    range: {
                        startLineNumber: line,
                        startColumn: 1,
                        endLineNumber: line,
                        endColumn: 1,
                    },
                    options: {
                        isWholeLine: true,
                        linesDecorationsClassName: className,
                    },
                }));

            collection.set([
                ...rows(changes.added, 'pm-gutter-added'),
                ...rows(changes.modified, 'pm-gutter-modified'),
                ...rows(changes.deleted, 'pm-gutter-deleted'),
            ]);
        };

        paint();
        // * Typing repaints once the person pauses, not on every key.
        const listener = instance.onDidChangeModelContent(() => {
            closePopup();
            window.clearTimeout(timer);
            timer = window.setTimeout(paint, 300);
        });

        return () => {
            window.clearTimeout(timer);
            listener.dispose();
            click.dispose();
            closePopup();
            collection.clear();
        };
    }, [instance, baseline]);
    return {
        editable,
        saveRef,
        pathRef,
        askRef,
        inlineRef,
        openBoxes,
        activeLock,
        syncHintRef,
        assistantRef,
        monacoRef,
        instance,
        setInstance,
        serverActive,
        serverDialog,
    };
}
