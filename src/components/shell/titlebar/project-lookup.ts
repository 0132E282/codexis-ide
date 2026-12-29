import { isHandoverTurn } from '@/components/shell/chat/limit-fallback';
import { restoreTurns } from '@/components/shell/chat/turn';
import { ide } from '@/lib/ide';
import type { AgentCli } from '@/lib/ide';
import { ideSettings } from '@/lib/ide-settings';
import type { SplitDragSource } from '@/lib/split-drag';
import type { SplitChat } from '@/lib/split-layout';
import {
    getChatSelection,
    getProjectTabs,
    listTabs,
} from '@/lib/workbench-tabs';

export type ProjectSource = Extract<SplitDragSource, { kind: 'project' }>;

export type ProjectLookup = {
    ready: boolean;
    chat: SplitChat | null;
    promise: Promise<SplitChat | null>;
    preview: Promise<void>;
    failed: boolean;
    notified: boolean;
    selection: { cli: AgentCli; model: string | null } | null;
};

export function createProjectLookup(source: ProjectSource) {
    const entry: ProjectLookup = {
        ready: false,
        chat: null,
        promise: Promise.resolve(null),
        preview: Promise.resolve(),
        failed: false,
        notified: false,
        selection: null,
    };
    entry.promise = ide.chatList(source.root).then((conversations) => {
        const latest = conversations[0];
        entry.chat =
            latest === undefined
                ? null
                : {
                      workspace: source.root,
                      conversation: latest.id,
                      title: latest.title,
                  };
        return entry.chat;
    });
    entry.preview = entry.promise
        .then(async (chat) => {
            const saved = getChatSelection(
                source.root,
                chat?.conversation ?? null,
            );
            const registered = listTabs(
                getProjectTabs(source.root),
                source.root,
            ).find(
                (tab) =>
                    tab.kind === 'chat' &&
                    tab.conversation === (chat?.conversation ?? null),
            );
            if (saved !== undefined) {
                entry.selection = saved;
                entry.ready = true;
                return;
            }
            if (registered?.kind === 'chat' && registered.cli !== null) {
                entry.selection = {
                    cli: registered.cli,
                    model: registered.model,
                };
                entry.ready = true;
                return;
            }
            const [settings, history] = await Promise.allSettled([
                ideSettings.get(),
                chat === null
                    ? Promise.resolve(null)
                    : ide.chatLoad(chat.conversation, source.root),
            ]);
            const last =
                history.status === 'fulfilled' && history.value !== null
                    ? restoreTurns(history.value).at(-1)
                    : undefined;
            // * A takeover leaves the chat on Claude.
            const lastCli =
                last !== undefined && isHandoverTurn(last)
                    ? 'claude'
                    : last?.cli;
            const defaultCli =
                settings.status === 'fulfilled'
                    ? settings.value.defaultCli || 'claude'
                    : 'claude';
            entry.selection = {
                cli: lastCli ?? defaultCli,
                model: null,
            };
            entry.ready = true;
        })
        .catch((error: unknown) => {
            entry.failed = true;
            throw error;
        });
    return entry;
}
