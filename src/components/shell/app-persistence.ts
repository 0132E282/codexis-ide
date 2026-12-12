import { errorText, type GridMember } from '@/lib/ide';
import { layOutEvenly, readingOrder } from '@/lib/split-layout';
import {
    getProjectTabs,
    isTabPane,
    paneIdOfTab,
    tabOfPane,
} from '@/lib/workbench-tabs';
import { toast } from 'sonner';

const MIXED_SPLIT_STORAGE_KEY = 'codexis.split-layout';
export const ONBOARDING_COMPLETED_STORAGE_KEY = 'codexis.onboarding.completed';

type SavedPane = {
    root: string;
    conversation?: number;
    tab?: string;
    title: string;
    tile: GridMember['tile'];
};

export const SIDEBAR_OPEN_WIDTH = 300;
export const SIDEBAR_MIN_WIDTH = 120;
export const NO_PANES: GridMember[] = [];

export function readMixedSplit(): GridMember[] {
    try {
        const saved: unknown = JSON.parse(
            localStorage.getItem(MIXED_SPLIT_STORAGE_KEY) ?? '[]',
        );

        if (!Array.isArray(saved)) {
            return [];
        }

        const panes = (saved as SavedPane[]).flatMap((pane): GridMember[] => {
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
    } catch {
        return [];
    }
}

export function saveMixedSplit(panes: GridMember[]) {
    try {
        if (panes.every((pane) => !isTabPane(pane.conversation))) {
            localStorage.removeItem(MIXED_SPLIT_STORAGE_KEY);

            return;
        }

        localStorage.setItem(
            MIXED_SPLIT_STORAGE_KEY,
            JSON.stringify(
                panes.map((pane): SavedPane => {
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
                }),
            ),
        );
    } catch (caught) {
        toast.error(errorText(caught));
    }
}

export function shouldShowOnboarding() {
    try {
        return (
            localStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY) !== 'true'
        );
    } catch {
        return true;
    }
}
