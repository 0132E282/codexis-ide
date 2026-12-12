import * as monaco from 'monaco-editor';

import type { CancellationToken, editor, languages } from 'monaco-editor';

import { toast } from 'sonner';

import { ideLanguageServer } from '@/lib/ide-language-server';

import type {
    CompletionItem,
    Diagnostic,
    DiagnosticsEvent,
    EditorPosition,
    EditorRange,
    FileEdits,
    LanguageServerId,
    RenamePlan,
    RequestKind,
    ServerFeatures,
    StatusEvent,
    TextEdit,
} from '@/lib/ide-language-server';

/** One model that a language server knows (the bridge keeps no other state about it). */
export type DocumentEntry = {
    model: editor.ITextModel;
    /** Root as the editor passes it to the commands. */
    requestRoot: string;
    /** Canonical root: the key events carry. */
    root: string;
    path: string;
    serverId: LanguageServerId;
    /** null while the server is not running: every provider then steps aside. */
    features: ServerFeatures | null;
    /** Sends the changes still waiting (the debounce) so a request sees the text the person sees. */
    flush: () => Promise<unknown>;
    /** Asks the person to confirm a rename plan. */
    confirmRename: (plan: RenamePlan) => Promise<boolean>;
    /** Opens a definition in another file of the project. */
    openTarget: (path: string, line: number, column: number) => void;
};

export const LANGUAGE_IDS = ['rust', 'php', 'csharp'] as const;

export const COMPLETION_TRIGGERS: Record<string, string[]> = {
    rust: ['.', ':'],
    php: ['>', ':', '$', '\\'],
    csharp: ['.'],
};

export const COMPLETION_KINDS = [
    'Text',
    'Method',
    'Function',
    'Constructor',
    'Field',
    'Variable',
    'Class',
    'Interface',
    'Module',
    'Property',
    'Unit',
    'Value',
    'Enum',
    'Keyword',
    'Snippet',
    'Color',
    'File',
    'Reference',
    'Folder',
    'EnumMember',
    'Constant',
    'Struct',
    'Event',
    'Operator',
    'TypeParameter',
] as const;

export const TARGET_SCHEME = 'lsp-target';

export const EXTERNAL_SCHEME = 'lsp-external';

export const entries = new Map<string, DocumentEntry>();

export const statusListeners = new Set<(event: StatusEvent) => void>();

export const featureListeners = new Set<() => void>();

export const resolveKeys = new WeakMap<languages.CompletionItem, string>();

export const keyOf = (model: editor.ITextModel) => model.uri.toString();

export function getEntry(model: editor.ITextModel | null) {
    return model === null ? undefined : entries.get(keyOf(model));
}

export function attachDocument(entry: DocumentEntry) {
    entries.set(keyOf(entry.model), entry);
}

/** Forgets the model and clears the markers the server drew on it. */
export function detachDocument(model: editor.ITextModel) {
    const entry = entries.get(keyOf(model));

    entries.delete(keyOf(model));

    if (entry !== undefined && !model.isDisposed()) {
        monaco.editor.setModelMarkers(model, `lsp:${entry.serverId}`, []);
    }
}

export function setEntryFeatures(
    entry: DocumentEntry,
    features: ServerFeatures | null,
) {
    entry.features = features;
    featureListeners.forEach((listener) => listener());
}

/** Called when any entry's features change (a server started or stopped). */
export function onFeaturesChanged(listener: () => void) {
    featureListeners.add(listener);

    return () => {
        featureListeners.delete(listener);
    };
}

/** Every status event, so a hook can reopen its document when a server is switched on. */
export function onServerStatus(listener: (event: StatusEvent) => void) {
    statusListeners.add(listener);

    return () => {
        statusListeners.delete(listener);
    };
}

export const toRange = (range: EditorRange) =>
    new monaco.Range(
        range.startLineNumber,
        range.startColumn,
        range.endLineNumber,
        range.endColumn,
    );

export const toEdits = (edits: TextEdit[]): languages.TextEdit[] =>
    edits.map((edit) => ({ range: toRange(edit.range), text: edit.text }));

/** An entry whose server is running and offers `feature`; otherwise the provider answers nothing without calling Rust. */
export function entryFor(
    model: editor.ITextModel,
    feature: keyof ServerFeatures,
) {
    const entry = getEntry(model);

    return entry !== undefined && entry.features?.[feature] === true
        ? entry
        : undefined;
}

/** One request. Failures (including `cancelled`, `timeout`, a stopped server) are silent: the person just gets no suggestion. */
export async function ask<T>(
    entry: DocumentEntry,
    kind: RequestKind,
    position: EditorPosition | null,
    options: object | null,
    token?: CancellationToken,
): Promise<T | undefined> {
    try {
        await entry.flush();

        if (token?.isCancellationRequested) {
            return undefined;
        }

        const result = await ideLanguageServer.request<T>(
            entry.requestRoot,
            entry.path,
            kind,
            position,
            options,
        );

        return token?.isCancellationRequested ? undefined : result;
    } catch {
        return undefined;
    }
}

export const SEVERITY: Record<Diagnostic['severity'], monaco.MarkerSeverity> = {
    1: monaco.MarkerSeverity.Error,
    2: monaco.MarkerSeverity.Warning,
    3: monaco.MarkerSeverity.Info,
    4: monaco.MarkerSeverity.Hint,
};

export function showDiagnostics(event: DiagnosticsEvent) {
    for (const entry of entries.values()) {
        if (
            entry.root !== event.root ||
            entry.path !== event.path ||
            entry.model.isDisposed()
        ) {
            continue;
        }

        monaco.editor.setModelMarkers(
            entry.model,
            `lsp:${event.serverId}`,
            event.diagnostics.map((diagnostic) => ({
                startLineNumber: diagnostic.range.startLineNumber,
                startColumn: diagnostic.range.startColumn,
                endLineNumber: diagnostic.range.endLineNumber,
                endColumn: diagnostic.range.endColumn,
                severity: SEVERITY[diagnostic.severity],
                message: diagnostic.message,
                source: diagnostic.source ?? undefined,
                code: diagnostic.code ?? undefined,
            })),
        );
    }
}

export function applyStatus(event: StatusEvent) {
    for (const entry of entries.values()) {
        if (
            entry.serverId === event.serverId &&
            (event.root === null || event.root === entry.root)
        ) {
            entry.features = event.state === 'running' ? event.features : null;
        }
    }

    featureListeners.forEach((listener) => listener());
    statusListeners.forEach((listener) => listener(event));
}

/** Writes a confirmed rename: open models take it as an editor edit (undo works, saving is the person's), closed files go through the backend. */
export async function applyRename(entry: DocumentEntry, plan: RenamePlan) {
    const closed: FileEdits[] = [];

    for (const file of plan.files) {
        const open = [...entries.values()].find(
            (candidate) =>
                candidate.requestRoot === entry.requestRoot &&
                candidate.path === file.path &&
                !candidate.model.isDisposed(),
        );

        if (open === undefined) {
            closed.push({
                path: file.path,
                edits: file.edits,
                expectedHash: file.expectedHash,
            });

            continue;
        }

        open.model.pushEditOperations(
            [],
            file.edits.map((edit) => ({
                range: toRange(edit.range),
                text: edit.text,
            })),
            () => null,
        );
    }

    if (closed.length === 0) {
        return;
    }

    try {
        const result = await ideLanguageServer.applyEdit(
            entry.requestRoot,
            closed,
        );

        for (const failure of result.failed) {
            toast.error(`${failure.path}: ${failure.error}`);
        }
    } catch (caught) {
        toast.error(String(caught));
    }
}

export function completionItem(
    _entry: DocumentEntry,
    item: CompletionItem,
    fallback: monaco.IRange,
): languages.CompletionItem {
    const kind =
        item.kind === null ? undefined : COMPLETION_KINDS[item.kind - 1];
    const result: languages.CompletionItem = {
        label: item.label,
        kind:
            kind === undefined
                ? monaco.languages.CompletionItemKind.Text
                : monaco.languages.CompletionItemKind[kind],
        detail: item.detail ?? undefined,
        documentation:
            item.documentation === null
                ? undefined
                : { value: item.documentation },
        insertText: item.insertText,
        insertTextRules: item.isSnippet
            ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            : undefined,
        range: item.range === null ? fallback : toRange(item.range),
        additionalTextEdits:
            item.additionalTextEdits.length === 0
                ? undefined
                : toEdits(item.additionalTextEdits),
        sortText: item.sortText ?? undefined,
        filterText: item.filterText ?? undefined,
        commitCharacters:
            item.commitCharacters.length === 0
                ? undefined
                : item.commitCharacters,
        preselect: item.preselect,
    };

    if (item.resolveKey !== null) {
        resolveKeys.set(result, item.resolveKey);
    }

    return result;
}
