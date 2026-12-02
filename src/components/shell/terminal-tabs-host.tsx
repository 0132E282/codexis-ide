import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ShellTerminal } from '@/components/ai-chat/activity-terminal';
import { ideSettings, SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';
import { paneIdOfTab, useAllTerminalTabs } from '@/lib/workbench-tabs';

// * Each terminal renders once into its own node that views adopt; moving the node never unmounts xterm or the shell.
const hosts = new Map<string, HTMLDivElement>();
let started = new Set<string>();
const listeners = new Set<() => void>();

const idOf = (root: string, key: string) => `${root}\n${key}`;

function hostOf(id: string) {
    let host = hosts.get(id);

    if (host === undefined) {
        host = document.createElement('div');
        host.className = 'flex h-full min-h-0 min-w-0 flex-1';
        hosts.set(id, host);
    }

    return host;
}

function start(id: string) {
    if (!started.has(id)) {
        started = new Set(started).add(id);
        listeners.forEach((listener) => listener());
    }
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
};

export function TerminalSlot({
    root,
    tabKey,
    isShown = true,
}: {
    root: string;
    tabKey: string;
    isShown?: boolean;
}) {
    const id = idOf(root, tabKey);
    const slot = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (isShown && slot.current !== null) {
            slot.current.appendChild(hostOf(id));
            start(id);
        }
    }, [id, isShown]);

    return (
        <div
            ref={slot}
            data-testid="terminal-tab-view"
            data-tab={tabKey}
            className="flex min-h-0 min-w-0 flex-1 bg-background"
        />
    );
}

function useTerminalFontSize() {
    const [fontSize, setFontSize] = useState(12);

    useEffect(() => {
        let isMounted = true;
        const load = () =>
            void ideSettings
                .get()
                .then((settings) => {
                    if (isMounted) {
                        setFontSize(settings.terminalFontSize);
                    }
                })
                .catch(() => undefined);

        load();
        window.addEventListener(SETTINGS_SAVED_EVENT, load);

        return () => {
            isMounted = false;
            window.removeEventListener(SETTINGS_SAVED_EVENT, load);
        };
    }, []);

    return fontSize;
}

const ignoreEnded = () => undefined;

export function TerminalTabsHost() {
    const terminals = useAllTerminalTabs();
    const shown = useSyncExternalStore(subscribe, () => started);
    const fontSize = useTerminalFontSize();

    useEffect(() => {
        const live = new Set(
            terminals.map((terminal) => idOf(terminal.root, terminal.key)),
        );

        for (const id of hosts.keys()) {
            if (!live.has(id)) {
                hosts.get(id)?.remove();
                hosts.delete(id);
                started.delete(id);
            }
        }
    }, [terminals]);

    return terminals.flatMap((terminal) => {
        const id = idOf(terminal.root, terminal.key);

        return shown.has(id)
            ? [
                  createPortal(
                      <ShellTerminal
                          terminalId={-paneIdOfTab(terminal.root, terminal.key)}
                          adoptedId={undefined}
                          root={terminal.root}
                          visible
                          fontSize={fontSize}
                          onEnded={ignoreEnded}
                      />,
                      hostOf(id),
                      id,
                  ),
              ]
            : [];
    });
}
