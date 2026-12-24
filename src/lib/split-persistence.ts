import { toast } from 'sonner';
import { errorText } from '@/lib/ide';
import type { GridMember } from '@/lib/ide';
import { layOutEvenly, readingOrder } from '@/lib/split-layout';
import {
    getProjectTabs,
    isTabPane,
    paneIdOfTab,
    tabOfPane,
} from '@/lib/workbench-tabs';

// * A split screen holding terminal or file tabs: the backend keeps chats only, so such a layout is kept here, whole.
const MIXED_SPLIT_STORAGE_KEY = 'codexis.split-layout';
const OTHER_GROUPS_STORAGE_KEY = 'codexis.split-other-groups';
type SavedPane = {
    root: string;
    /** A chat's conversation, or the key of a terminal or file tab. */
    conversation?: number;
    tab?: string;
    title: string;
    tile: GridMember['tile'];
};

function restorePanes(saved: SavedPane[]): GridMember[] {
    const panes = saved.flatMap((pane): GridMember[] => {
        if (typeof pane.root !== 'string') {
            return [];
        }

        if (typeof pane.conversation === 'number') {
            return [
                {
                    workspace: pane.root,
                    conversation: pane.conversation,
                    title: pane.title,
                    tile: pane.tile,
                },
            ];
        }

        const key = pane.tab ?? '';
        // * A terminal tab closed since is gone; a file pane only needs its path.
        const isLive =
            key.startsWith('file:') ||
            getProjectTabs(pane.root).terminals.some(
                (terminal) => terminal.key === key,
            );

        return isLive
            ? [
                  {
                      workspace: pane.root,
                      conversation: paneIdOfTab(pane.root, key),
                      title: pane.title,
                      tile: pane.tile,
                  },
              ]
            : [];
    });

    return panes.length === saved.length
        ? panes
        : layOutEvenly(readingOrder(panes));
}

function serializePanes(panes: GridMember[]): SavedPane[] {
    return panes.map((pane): SavedPane => {
        const tab = tabOfPane(pane.conversation);

        return tab === null
            ? {
                  root: pane.workspace,
                  conversation: pane.conversation,
                  title: pane.title,
                  tile: pane.tile,
              }
            : {
                  root: tab.root,
                  tab: tab.key,
                  title: pane.title,
                  tile: pane.tile,
              };
    });
}

export function readMixedSplit(): GridMember[] {
    try {
        const saved: unknown = JSON.parse(
            localStorage.getItem(MIXED_SPLIT_STORAGE_KEY) ?? '[]',
        );

        return Array.isArray(saved) ? restorePanes(saved as SavedPane[]) : [];
    } catch {
        return [];
    }
}

export function readOtherGroups(): GridMember[][] {
    try {
        const saved: unknown = JSON.parse(
            localStorage.getItem(OTHER_GROUPS_STORAGE_KEY) ?? '[]',
        );

        return Array.isArray(saved)
            ? (saved as SavedPane[][])
                  .filter(Array.isArray)
                  .map(restorePanes)
                  .filter((panes) => panes.length >= 2)
            : [];
    } catch {
        return [];
    }
}

export function saveMixedSplit(panes: GridMember[], others: GridMember[][]) {
    try {
        if (panes.every((pane) => !isTabPane(pane.conversation))) {
            localStorage.removeItem(MIXED_SPLIT_STORAGE_KEY);
        } else {
            localStorage.setItem(
                MIXED_SPLIT_STORAGE_KEY,
                JSON.stringify(serializePanes(panes)),
            );
        }

        if (others.length === 0) {
            localStorage.removeItem(OTHER_GROUPS_STORAGE_KEY);
        } else {
            localStorage.setItem(
                OTHER_GROUPS_STORAGE_KEY,
                JSON.stringify(others.map(serializePanes)),
            );
        }
    } catch (caught) {
        toast.error(errorText(caught));
    }
}
