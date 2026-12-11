import type { Terminal } from '@xterm/xterm';

import '@xterm/xterm/css/xterm.css';

import { useEffect, useRef } from 'react';

import { TREE_PATH_MIME } from '@/components/code-viewer/constants';

import { ide, onTerminalData, onTerminalExit } from '@/lib/ide';

import { cn } from '@/lib/utils';

import { t, translateError } from '@/lib/i18n';

/** `path` as one shell word: left as is when it is plain, otherwise in single quotes. */
export function shellQuote(path: string): string {
    return /^[\w@%+=:,./-]+$/.test(path)
        ? path
        : `'${path.replaceAll("'", "'\\''")}'`;
}

export const THEME = {
    dark: { background: '#101010', foreground: '#f2f2f2' },
    light: { background: '#f5f5f5', foreground: '#1a1a1a' },
} as const;

/** Unique per mount, so a shell that is still closing never shares its id with the one that replaces it. */
// * Shell ids are shared by every window (the backend keeps them in one map and the events reach all windows), so each page has its own prefix.
export const SESSION_PREFIX = `shell-${crypto.randomUUID().slice(0, 8)}`;

export let sessionCounter = 0;

export const nextSessionId = () => `${SESSION_PREFIX}-${sessionCounter++}`;

/** The shells of this window that are open, by the id of the terminal that shows them. */
export const liveShells = new Map<number, string>();

/** Shells given to another window: they keep running, so closing their terminal here must not end them. */
export const handedOffShells = new Set<string>();

/** The ids of the shells this window has open, to take to a separate window. */
export function listShellIds(): string[] {
    return [...liveShells.values()];
}

/** Marks the shells as moved to another window, which now owns them. */
export function markShellsHandedOff(ids: string[]) {
    ids.forEach((id) => handedOffShells.add(id));
}

export const MAX_ADOPTED_SHELLS = 16;

/** The shells a separate window was opened with (`?sessions=a,b`): only well-formed ids, no repeats. */
export function readAdoptedShellIds(): string[] {
    const asked =
        new URLSearchParams(window.location.search).get('sessions') ?? '';
    const ids = asked
        .split(',')
        .filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id));

    return [...new Set(ids)].slice(0, MAX_ADOPTED_SHELLS);
}

/** One real shell in the project folder, drawn by xterm.js; everything typed goes straight to it. */
export function ShellTerminal({
    terminalId,
    adoptedId,
    root,
    visible,
    fontSize,
    onEnded,
}: {
    terminalId: number;
    /** A shell that is already running (taken over from another window): shown again instead of opening a new one. */
    adoptedId: string | undefined;
    root: string | undefined;
    /** Hidden terminals stay alive (their shell goes on) but are not drawn. */
    visible: boolean;
    fontSize: number;
    onEnded: () => void;
}) {
    const host = useRef<HTMLDivElement>(null);
    const terminal = useRef<Terminal | null>(null);
    const currentFontSize = useRef(fontSize);
    const refit = useRef<() => void>(() => undefined);
    const ended = useRef(onEnded);

    useEffect(() => {
        ended.current = onEnded;
    }, [onEnded]);

    useEffect(() => {
        currentFontSize.current = fontSize;

        if (terminal.current !== null) {
            terminal.current.options.fontSize = fontSize;
            refit.current();
        }
    }, [fontSize]);

    useEffect(() => {
        if (visible) {
            refit.current();
        }
    }, [visible]);

    useEffect(() => {
        const element = host.current;

        if (element === null) {
            return;
        }

        let sessionId = adoptedId ?? nextSessionId();
        let cancelled = false;
        let cleanup = () => {};

        void Promise.all([
            import('@xterm/xterm'),
            import('@xterm/addon-fit'),
        ]).then(async ([xterm, addon]) => {
            if (cancelled) {
                return;
            }

            const instance: Terminal = new xterm.Terminal({
                cursorBlink: true,
                fontSize: currentFontSize.current,
                fontFamily:
                    'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                scrollback: 5000,
                theme: document.documentElement.classList.contains('dark')
                    ? THEME.dark
                    : THEME.light,
            });
            terminal.current = instance;
            const fit = new addon.FitAddon();

            instance.loadAddon(fit);
            instance.open(element);

            let lastResize: { columns: number; rows: number } | null = null;
            const fitNow = () => {
                // * A hidden terminal has no size to fit to.
                if (element.offsetWidth === 0 || element.offsetHeight === 0) {
                    return;
                }

                fit.fit();
                const columns = instance.cols;
                const rows = instance.rows;

                if (
                    lastResize?.columns === columns &&
                    lastResize.rows === rows
                ) {
                    return;
                }

                lastResize = { columns, rows };
                void ide
                    .terminalResize(sessionId, columns, rows)
                    .catch(() => undefined);
            };

            fit.fit();
            refit.current = fitNow;

            // * A shell taken over keeps printing while its screen is rebuilt: what arrives meanwhile waits for the snapshot.
            let waiting: { data: string; end?: number }[] | null =
                adoptedId === undefined ? null : [];
            const stops = await Promise.all([
                onTerminalData((event) => {
                    if (event.id !== sessionId) {
                        return;
                    }

                    if (waiting === null) {
                        instance.write(event.data);
                    } else {
                        waiting.push(event);
                    }
                }),
                onTerminalExit((id) => {
                    if (id === sessionId) {
                        instance.writeln(
                            `\r\n\x1b[90m[${t('activity_terminal.shell_exited')}]\x1b[0m`,
                        );
                        ended.current();
                    }
                }),
            ]);

            // * Each write waits for the one before it: separate invokes may reach the shell out of order, and typing (an IME sends several chunks per key) would come out scrambled or short.
            let writes: Promise<unknown> = Promise.resolve();
            const sendInput = (data: string) => {
                writes = writes
                    .then(() => ide.terminalWrite(sessionId, data))
                    .catch(() => undefined);
            };
            const input = instance.onData(sendInput);
            const observer = new ResizeObserver(fitNow);

            observer.observe(element);

            // * A file or folder dragged from the file tree is typed at the cursor as a path (the shell starts in the project folder, so the relative path fits); it is not run.
            const acceptsDrop = (event: DragEvent) =>
                event.dataTransfer?.types.includes(TREE_PATH_MIME) === true;
            const onDragOver = (event: DragEvent) => {
                if (acceptsDrop(event)) {
                    event.preventDefault();
                }
            };
            const onDrop = (event: DragEvent) => {
                const path = event.dataTransfer?.getData(TREE_PATH_MIME);

                if (!acceptsDrop(event) || !path) {
                    return;
                }

                event.preventDefault();
                sendInput(`${shellQuote(path)} `);
                instance.focus();
            };

            element.addEventListener('dragover', onDragOver);
            element.addEventListener('drop', onDrop);

            cleanup = () => {
                element.removeEventListener('dragover', onDragOver);
                element.removeEventListener('drop', onDrop);
                observer.disconnect();
                input.dispose();
                stops.forEach((stop) => stop());
                liveShells.delete(terminalId);

                if (!handedOffShells.has(sessionId)) {
                    void ide.terminalClose(sessionId).catch(() => undefined);
                }

                instance.dispose();
                terminal.current = null;
            };

            if (cancelled) {
                cleanup();

                return;
            }

            if (adoptedId !== undefined) {
                try {
                    const snapshot = await ide.terminalSnapshot(adoptedId);

                    if (cancelled) {
                        return;
                    }

                    instance.write(snapshot.data);

                    // * Chunks the snapshot already holds are not written twice.
                    waiting
                        ?.filter(
                            (event) =>
                                event.end === undefined ||
                                event.end > snapshot.end,
                        )
                        .forEach((event) => instance.write(event.data));
                    waiting = null;
                    liveShells.set(terminalId, sessionId);
                    fitNow();
                    instance.focus();

                    return;
                } catch {
                    if (cancelled) {
                        return;
                    }

                    // * The shell is gone (it ended in between): this terminal starts a new one.
                    waiting = null;
                    sessionId = nextSessionId();
                }
            }

            try {
                await ide.terminalOpen(
                    sessionId,
                    instance.cols,
                    instance.rows,
                    root,
                );
                liveShells.set(terminalId, sessionId);
                instance.focus();
            } catch (caught) {
                const message =
                    caught instanceof Error ? caught.message : String(caught);

                // * An already open terminal is not an error: keep using it.
                if (message === translateError('terminal.exists')) {
                    liveShells.set(terminalId, sessionId);
                    instance.focus();

                    return;
                }

                instance.writeln(`\x1b[31m${message}\x1b[0m`);
            }
        });

        return () => {
            cancelled = true;
            cleanup();
        };
    }, [root, terminalId, adoptedId]);

    return (
        // * xterm sits out of flow so its fitted pixel width never feeds back into the width of the column.
        <div
            className={cn(
                'relative min-h-0 min-w-0 flex-1',
                !visible && 'hidden',
            )}
        >
            <div
                ref={host}
                className="absolute inset-0 overflow-hidden px-3 py-2"
            />
        </div>
    );
}
