import { referenceLabel } from '@/lib/code-reference';
import { useMonacoLifecycle } from './use-monaco-lifecycle';

import { createRoot } from 'react-dom/client';

import { InlineAsk } from '@/components/ai-chat/inline-ask';

import type { editor, Range } from 'monaco-editor';

import { useMemo } from 'react';

import {
    languageOf,
    READ_ONLY_OPTIONS,
} from '@/components/ai-chat/monaco-setup';

import {
    editorMonacoOptions,
    useEditorTypography,
} from '@/lib/editor-typography';

import type MonacoCode from './monaco-code';

export function useMonacoEditorModel({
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
}: Parameters<typeof MonacoCode>[0]) {
    const {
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
    } = useMonacoLifecycle({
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

    // * The comment box: a layer floating over the editor (position: absolute, above the lines), just under the picked lines. It pushes nothing: no room is made for it, so the lines and their numbers stay where they are.
    const openInlineAsk = (
        instance: editor.ICodeEditor,
        range: Range | null,
        _anchorLine: number,
        selection: { startLine: number; endLine: number; text: string },
        ask: NonNullable<typeof onInlineAsk>,
    ) => {
        // * One chat frame only: while the AI answers in the open box a second one does not open; otherwise the open box is replaced by the new one.
        if (activeLock.current?.current) {
            return;
        }

        [...openBoxes.current].forEach((closeOpen) => closeOpen());

        const node = document.createElement('div');
        const root = createRoot(node);
        const marked = instance.createDecorationsCollection(
            range === null
                ? []
                : [{ range, options: { inlineClassName: 'pm-asked-range' } }],
        );
        // * The asked lines keep their own mark: the selection (and its avatar) steps aside so it does not peek out from behind the box.
        if (range !== null) {
            instance.setPosition(range.getEndPosition());
        }

        const widgetId = `pm.inline-ask.${Date.now()}`;
        // * Under the last picked line, kept inside the editor (it slides up when the answer grows past the bottom).
        const place = () => {
            const {
                contentLeft,
                contentWidth,
                verticalScrollbarWidth,
                height,
            } = instance.getLayoutInfo();

            // * Docked at the bottom of the editor (it grows upward), so it never covers the lines being asked about from below and the input stays where the eye rests.
            node.style.left = `${contentLeft}px`;
            node.style.width = `${contentWidth - verticalScrollbarWidth}px`;
            node.style.maxHeight = `${Math.floor(height * 0.8)}px`;
            node.style.top = 'auto';
            node.style.bottom = '8px';
        };

        node.style.position = 'absolute';
        node.style.zIndex = '50';
        node.style.overflowY = 'auto';
        // * The wheel scrolls the box (when its answer is long), not the editor behind it.
        node.addEventListener('wheel', (event) => event.stopPropagation(), {
            passive: true,
        });

        const widget: editor.IOverlayWidget = {
            getId: () => widgetId,
            getDomNode: () => node,
            getPosition: () => null,
        };
        const layout = instance.onDidLayoutChange(place);
        const scroll = instance.onDidScrollChange(place);

        const host = boxHost?.current ?? null;

        if (host === null) {
            instance.addOverlayWidget(widget);
        } else {
            host.appendChild(node);
        }

        place();

        const locked = { current: false };
        activeLock.current = locked;
        // * A click outside the box closes it (not while the AI is answering) (added a tick later, so the click that opened it does not).
        const outside = (event: PointerEvent) => {
            if (!locked.current && !node.contains(event.target as Node)) {
                close();
            }
        };
        const outsideTimer = window.setTimeout(
            () => document.addEventListener('pointerdown', outside, true),
            0,
        );

        const close = () => {
            window.clearTimeout(outsideTimer);
            document.removeEventListener('pointerdown', outside, true);
            openBoxes.current.delete(close);

            if (activeLock.current === locked) {
                activeLock.current = null;
            }

            host?.removeEventListener('pm-close-boxes', close);
            // * First, so the box is gone even when the editor was disposed before it.
            if (host !== null) {
                node.remove();
            }

            // * The editor may be gone already (the file reloaded under the box): its own parts are best effort, the box's React tree always goes.
            try {
                syncHintRef.current();
                layout.dispose();
                scroll.dispose();
                marked.clear();

                if (host === null) {
                    instance.removeOverlayWidget(widget);
                }

                instance.focus();
            } catch {
                // * Disposed with the editor.
            }

            // * Not inside this call: React may be rendering the box that asked to close.
            queueMicrotask(() => root.unmount());
        };

        // * The viewer closes them all at once (an edit decided, another file opened).
        host?.addEventListener('pm-close-boxes', close);
        openBoxes.current.add(close);
        syncHintRef.current();
        root.render(
            <InlineAsk
                label={referenceLabel({
                    path: pathRef.current,
                    ...selection,
                })}
                assistant={assistantRef.current ?? {}}
                ask={(question, conversation, signal, onStep, files) =>
                    ask(
                        selection,
                        question,
                        conversation,
                        signal,
                        onStep,
                        files,
                    )
                }
                onClose={close}
                onHeight={place}
                locked={locked}
            />,
        );
    };

    // * Asks about the lines selected in the editor: the comment box when the page gives one, else the chat takes them as a reference.
    const askSelection = (instance: editor.ICodeEditor) => {
        const range = instance.getSelection();
        const model = instance.getModel();

        if (range === null || model === null) {
            return;
        }

        const inline = inlineRef.current;
        // * Nothing selected: the whole file is what is asked about (startLine 0 means a whole file), the box opens under the cursor.
        const whole = range.isEmpty();
        const selection = whole
            ? { startLine: 0, endLine: 0, text: pathRef.current }
            : {
                  startLine: range.startLineNumber,
                  // * A selection that ends at a line's very start does not include that line.
                  endLine:
                      range.endColumn === 1 &&
                      range.endLineNumber > range.startLineNumber
                          ? range.endLineNumber - 1
                          : range.endLineNumber,
                  text: model.getValueInRange(range),
              };

        if (inline !== undefined) {
            openInlineAsk(
                instance,
                whole ? null : range,
                whole ? range.startLineNumber : selection.endLine,
                selection,
                inline,
            );

            return;
        }

        askRef.current?.(selection);
    };

    // * One options object per real change: a new object on every render would make the editor apply its options (a layout) on every key.
    const isMarkdown = languageOf(path) === 'markdown';
    const typography = useEditorTypography();
    const monacoOptions = useMemo(
        () => ({
            ...READ_ONLY_OPTIONS,
            ...editorMonacoOptions(typography),
            readOnly: !editable,
            domReadOnly: !editable,
            // * Markdown is prose: its long lines wrap (keeping their indent) instead of running off the side.
            ...(editorOptions === undefined
                ? {}
                : {
                      wordWrap: editorOptions.wordWrap
                          ? ('on' as const)
                          : ('off' as const),
                      wrappingIndent: 'same' as const,
                      guides: {
                          ...READ_ONLY_OPTIONS.guides,
                          indentation: editorOptions.indentGuides,
                      },
                      renderWhitespace: editorOptions.showWhitespace
                          ? ('all' as const)
                          : ('none' as const),
                      scrollBeyondLastLine: editorOptions.scrollPastEnd,
                      tabSize: editorOptions.tabSize,
                      tabFocusMode: !editorOptions.tabKeyIndents,
                  }),
            // * A running language server answers hover and suggestions: the words of the file are then not offered too.
            ...(serverActive
                ? {
                      hover: { enabled: 'on' as const },
                      wordBasedSuggestions: 'off' as const,
                  }
                : {}),
            ...(isMarkdown
                ? {
                      wordWrap: 'on' as const,
                      wrappingIndent: 'same' as const,
                  }
                : {}),
        }),
        [editable, isMarkdown, editorOptions, serverActive, typography],
    );
    return {
        saveRef,
        pathRef,
        askRef,
        inlineRef,
        syncHintRef,
        assistantRef,
        monacoRef,
        instance,
        setInstance,
        serverDialog,
        askSelection,
        monacoOptions,
    };
}
