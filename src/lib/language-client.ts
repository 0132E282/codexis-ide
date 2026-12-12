import { t } from '@/lib/i18n';
import type {
    CompletionItem,
    CompletionResult,
    DefinitionTarget,
    HoverResult,
    PrepareRenameResult,
    RenamePlan,
    SignatureHelpResult,
    TextEdit,
} from '@/lib/ide-language-server';
import { ideLanguageServer } from '@/lib/ide-language-server';
import { onDocumentSaved } from '@/lib/language-save';
import * as monaco from 'monaco-editor';
import { toast } from 'sonner';
import {
    applyRename,
    applyStatus,
    ask,
    COMPLETION_TRIGGERS,
    completionItem,
    entries,
    entryFor,
    EXTERNAL_SCHEME,
    getEntry,
    LANGUAGE_IDS,
    resolveKeys,
    showDiagnostics,
    TARGET_SCHEME,
    toEdits,
    toRange,
} from './language-client-state';

export function registerFor(languageId: string) {
    monaco.languages.registerCompletionItemProvider(languageId, {
        triggerCharacters: COMPLETION_TRIGGERS[languageId],
        provideCompletionItems: async (model, position, context, token) => {
            const entry = entryFor(model, 'completion');

            if (entry === undefined) {
                return undefined;
            }

            const word = model.getWordUntilPosition(position);
            const result = await ask<CompletionResult>(
                entry,
                'completion',
                { lineNumber: position.lineNumber, column: position.column },
                {
                    // * Monaco 0 invoke, 1 character, 2 incomplete list -> LSP 1, 2, 3.
                    triggerKind: context.triggerKind + 1,
                    ...(context.triggerCharacter === undefined
                        ? {}
                        : { triggerCharacter: context.triggerCharacter }),
                },
                token,
            );

            if (result === undefined) {
                return undefined;
            }

            const fallback = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: word.endColumn,
            };

            return {
                incomplete: result.isIncomplete,
                suggestions: result.items.map((item) =>
                    completionItem(entry, item, fallback),
                ),
            };
        },
        resolveCompletionItem: async (item, token) => {
            const key = resolveKeys.get(item);
            const entry = [...entries.values()].find(
                (candidate) =>
                    candidate.features?.completionResolve === true &&
                    !candidate.model.isDisposed() &&
                    candidate.model.getLanguageId() === languageId,
            );

            if (key === undefined || entry === undefined) {
                return item;
            }

            const resolved = await ask<CompletionItem>(
                entry,
                'completion_resolve',
                null,
                { resolveKey: key },
                token,
            );

            if (resolved === undefined) {
                return item;
            }

            return {
                ...item,
                detail: resolved.detail ?? item.detail,
                documentation:
                    resolved.documentation === null
                        ? item.documentation
                        : { value: resolved.documentation },
                additionalTextEdits:
                    resolved.additionalTextEdits.length === 0
                        ? item.additionalTextEdits
                        : toEdits(resolved.additionalTextEdits),
            };
        },
    });

    monaco.languages.registerHoverProvider(languageId, {
        provideHover: async (model, position, token) => {
            const entry = entryFor(model, 'hover');
            const result =
                entry === undefined
                    ? undefined
                    : await ask<HoverResult>(
                          entry,
                          'hover',
                          {
                              lineNumber: position.lineNumber,
                              column: position.column,
                          },
                          null,
                          token,
                      );

            return result === undefined || result === null
                ? undefined
                : {
                      range:
                          result.range === null
                              ? undefined
                              : toRange(result.range),
                      contents: [{ value: result.contents }],
                  };
        },
    });

    monaco.languages.registerSignatureHelpProvider(languageId, {
        signatureHelpTriggerCharacters: ['(', ','],
        signatureHelpRetriggerCharacters: [')'],
        provideSignatureHelp: async (model, position, token, context) => {
            const entry = entryFor(model, 'signatureHelp');
            const result =
                entry === undefined
                    ? undefined
                    : await ask<SignatureHelpResult>(
                          entry,
                          'signature_help',
                          {
                              lineNumber: position.lineNumber,
                              column: position.column,
                          },
                          {
                              triggerKind: context.triggerKind,
                              ...(context.triggerCharacter === undefined
                                  ? {}
                                  : {
                                        triggerCharacter:
                                            context.triggerCharacter,
                                    }),
                              isRetrigger: context.isRetrigger,
                          },
                          token,
                      );

            if (result === undefined || result === null) {
                return undefined;
            }

            return {
                value: {
                    signatures: result.signatures.map((signature) => ({
                        label: signature.label,
                        documentation:
                            signature.documentation === null
                                ? undefined
                                : { value: signature.documentation },
                        parameters: signature.parameters.map((parameter) => ({
                            label: parameter.label,
                            documentation:
                                parameter.documentation === null
                                    ? undefined
                                    : { value: parameter.documentation },
                        })),
                    })),
                    activeSignature: result.activeSignature,
                    activeParameter: result.activeParameter,
                },
                dispose: () => {},
            };
        },
    });

    monaco.languages.registerDefinitionProvider(languageId, {
        provideDefinition: async (model, position, token) => {
            const entry = entryFor(model, 'definition');
            const targets =
                entry === undefined
                    ? undefined
                    : await ask<DefinitionTarget[]>(
                          entry,
                          'definition',
                          {
                              lineNumber: position.lineNumber,
                              column: position.column,
                          },
                          null,
                          token,
                      );

            if (entry === undefined || targets === undefined) {
                return undefined;
            }

            // * Same file: Monaco jumps itself. Another file or outside the project: a marker URI that the opener below turns into "open this file" or a notice.
            return targets.map((target) => ({
                uri:
                    target.path === entry.path
                        ? model.uri
                        : target.path !== null
                          ? monaco.Uri.from({
                                scheme: TARGET_SCHEME,
                                path: `/${target.path}`,
                            })
                          : monaco.Uri.from({
                                scheme: EXTERNAL_SCHEME,
                                path: `/${target.external ?? ''}`,
                            }),
                range: toRange(target.range),
            }));
        },
    });

    monaco.languages.registerRenameProvider(languageId, {
        resolveRenameLocation: async (model, position, token) => {
            const entry = entryFor(model, 'rename');

            if (entry === undefined) {
                return undefined;
            }

            const word = model.getWordAtPosition(position);
            const wordRange = new monaco.Range(
                position.lineNumber,
                word?.startColumn ?? position.column,
                position.lineNumber,
                word?.endColumn ?? position.column,
            );

            // * A server with no prepare support is answered by Rust with the word at the caret.
            const result = entry.features?.prepareRename
                ? await ask<PrepareRenameResult>(
                      entry,
                      'prepare_rename',
                      {
                          lineNumber: position.lineNumber,
                          column: position.column,
                      },
                      null,
                      token,
                  )
                : {
                      range: {
                          startLineNumber: wordRange.startLineNumber,
                          startColumn: wordRange.startColumn,
                          endLineNumber: wordRange.endLineNumber,
                          endColumn: wordRange.endColumn,
                      },
                      placeholder: word?.word ?? '',
                  };

            return result === undefined || result === null
                ? {
                      range: wordRange,
                      text: '',
                      rejectReason: t('language_server.cannot_rename'),
                  }
                : { range: toRange(result.range), text: result.placeholder };
        },
        provideRenameEdits: async (model, position, newName, token) => {
            const entry = entryFor(model, 'rename');

            if (entry === undefined) {
                return undefined;
            }

            const plan = await ask<RenamePlan>(
                entry,
                'rename',
                { lineNumber: position.lineNumber, column: position.column },
                { newName },
                token,
            );

            if (plan === undefined || plan.files.length === 0) {
                return {
                    edits: [],
                    rejectReason: t('language_server.rename_nothing'),
                };
            }

            if (
                token.isCancellationRequested ||
                !(await entry.confirmRename(plan))
            ) {
                return { edits: [] };
            }

            await applyRename(entry, plan);

            // * Applied above: Monaco must not apply the edits a second time.
            return { edits: [] };
        },
    });

    monaco.languages.registerDocumentFormattingEditProvider(languageId, {
        provideDocumentFormattingEdits: async (model, options, token) => {
            const entry = entryFor(model, 'formatting');
            const edits =
                entry === undefined
                    ? undefined
                    : await ask<TextEdit[]>(
                          entry,
                          'formatting',
                          null,
                          {
                              tabSize: options.tabSize,
                              insertSpaces: options.insertSpaces,
                          },
                          token,
                      );

            return edits === undefined ? undefined : toEdits(edits);
        },
    });
}

/** Registers the providers once; every provider ignores a model that is not in the registry, so with no server running the editor behaves as before. */
let started = false;

export function startLanguageClient() {
    if (started) {
        return;
    }

    started = true;
    LANGUAGE_IDS.forEach(registerFor);

    monaco.editor.registerEditorOpener({
        openCodeEditor: (source, resource, selection) => {
            if (
                resource.scheme !== TARGET_SCHEME &&
                resource.scheme !== EXTERNAL_SCHEME
            ) {
                return false;
            }

            const entry = getEntry(source.getModel());
            const place = (selection ?? {}) as Partial<monaco.IRange> &
                Partial<monaco.IPosition>;
            const line = place.startLineNumber ?? place.lineNumber ?? 1;
            const column = place.startColumn ?? place.column ?? 1;

            if (resource.scheme === EXTERNAL_SCHEME) {
                toast.info(
                    t('language_server.external_definition', {
                        path: resource.path.replace(/^\//, ''),
                    }),
                );
            } else {
                entry?.openTarget(
                    resource.path.replace(/^\//, ''),
                    line,
                    column,
                );
            }

            return true;
        },
    });

    onDocumentSaved((root, path, text) => {
        const entry = [...entries.values()].find(
            (candidate) =>
                candidate.requestRoot === root && candidate.path === path,
        );

        if (entry !== undefined) {
            void ideLanguageServer
                .documentSave(entry.requestRoot, path, text)
                .catch(() => {});
        }
    });

    // * Outside Tauri (the browser build) `listen` throws: the bridge then simply never hears from a server.
    try {
        void ideLanguageServer.onDiagnostics(showDiagnostics).catch(() => {});
        void ideLanguageServer.onStatus(applyStatus).catch(() => {});
    } catch {
        // * No backend: nothing to listen to.
    }
}

export {
    attachDocument,
    detachDocument,
    getEntry,
    onFeaturesChanged,
    onServerStatus,
    setEntryFeatures,
} from './language-client-state';
export type { DocumentEntry } from './language-client-state';
