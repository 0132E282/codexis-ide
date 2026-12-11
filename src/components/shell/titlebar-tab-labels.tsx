import {
    Database,
    Files,
    GitCompareArrows,
    GitPullRequest,
    History,
    LayoutGrid,
    ListChecks,
    MessageSquare,
    MessagesSquare,
    Smartphone,
    SquareTerminal,
    type LucideIcon,
} from 'lucide-react';

import { FileIcon } from '@/components/ai-chat/file-icon';

import { CLI_ICONS, MODELS } from '@/components/shell/chat/cli-options';

import type { AgentCli, GridTile } from '@/lib/ide';

import { t } from '@/lib/i18n';

import type { SplitChat } from '@/lib/split-layout';

import { paneIdOfTab } from '@/lib/workbench-tabs';

import type { GitMark, WorkbenchTab } from '@/lib/workbench-tabs';

export const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);

export const shortcut = (key: string, shift = false) =>
    IS_MAC
        ? `⌘${shift ? '⇧' : ''}${key}`
        : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

export type PanelChoice =
    | 'changes'
    | 'files'
    | 'plans'
    | 'background'
    | 'history'
    | 'pull_requests'
    | 'data'
    | 'side_chat'
    | 'mobile';

export const PANEL_CHOICES: {
    id: PanelChoice;
    icon: LucideIcon;
    label: () => string;
    shortcut?: string;
}[] = [
    {
        id: 'changes',
        icon: GitCompareArrows,
        label: () => t('titlebar_tabs.changes'),
    },
    { id: 'files', icon: Files, label: () => t('common.files') },
    { id: 'plans', icon: LayoutGrid, label: () => t('plans.title') },
    {
        id: 'background',
        icon: ListChecks,
        label: () => t('background_tasks.title'),
    },
    { id: 'history', icon: History, label: () => t('history.title') },
    {
        id: 'pull_requests',
        icon: GitPullRequest,
        label: () => t('github_pr.title'),
    },
    { id: 'data', icon: Database, label: () => t('data_pane.title') },
    {
        id: 'side_chat',
        icon: MessagesSquare,
        label: () => t('side_chat.title'),
        shortcut: shortcut(';'),
    },
    {
        id: 'mobile',
        icon: Smartphone,
        label: () => t('common.connect_phone'),
    },
];

export const panelChoiceOf = (id: PanelChoice) =>
    PANEL_CHOICES.find((choice) => choice.id === id) ?? PANEL_CHOICES[0];

export const CLI_NAMES: Record<AgentCli, string> = {
    claude: 'Claude',
    codex: 'Codex',
    ollama: 'Ollama',
    antigravity: 'Antigravity',
    openclaw: 'OpenClaw',
};

export function shortProjectName(name: string) {
    return name.length > 16 ? name.replace(/^[^-_\s]+[-_\s]/, '') : name;
}

export const modelLabelOf = (cli: AgentCli, model: string | null) =>
    model === null
        ? CLI_NAMES[cli]
        : (MODELS[cli].find((option) => option.value === model)?.label ??
          model);

export const fileName = (path: string) => path.split('/').pop() ?? path;

export const parentFolder = (path: string) =>
    path.split('/').slice(-2, -1)[0] ?? '';

export function labelTabs(
    tabs: WorkbenchTab[],
    projectNameOf: (root: string) => string,
) {
    const labels = new Map<
        string,
        { name: string; suffix: string; tooltip: string }
    >();

    for (const tab of tabs) {
        if (tab.kind === 'chat') {
            const projectName = projectNameOf(tab.root);
            const project = shortProjectName(projectName);
            const title = tab.title || t('titlebar_tabs.new_chat_title');
            const model =
                tab.cli === null ? title : modelLabelOf(tab.cli, tab.model);

            labels.set(tab.key, {
                name: `${project} – ${model}`,
                suffix: '',
                tooltip: t('titlebar_tabs.chat_tooltip', {
                    project: projectName,
                    title,
                    model:
                        tab.model ??
                        (tab.cli === null
                            ? t('titlebar_tabs.default_model')
                            : `${CLI_NAMES[tab.cli]} (${t('titlebar_tabs.default_model')})`),
                }),
            });
        } else if (tab.kind === 'terminal') {
            labels.set(tab.key, {
                name: t('titlebar_tabs.terminal_title', {
                    number: tab.number,
                }),
                suffix: '',
                tooltip: t('titlebar_tabs.terminal_tooltip', {
                    number: tab.number,
                    path: tab.root,
                }),
            });
        } else {
            labels.set(tab.key, {
                name: fileName(tab.path),
                suffix: '',
                tooltip: tab.path,
            });
        }
    }

    const seen = new Map<string, WorkbenchTab[]>();

    for (const tab of tabs) {
        const name = labels.get(tab.key)?.name ?? '';

        const same = seen.get(name);

        if (same === undefined) {
            seen.set(name, [tab]);
        } else {
            same.push(tab);
        }
    }

    for (const same of seen.values()) {
        if (same.length < 2) {
            continue;
        }

        same.forEach((tab, index) => {
            const label = labels.get(tab.key);

            if (label === undefined) {
                return;
            }

            if (tab.kind === 'file') {
                label.suffix = parentFolder(tab.path);
            } else if (tab.kind === 'chat' && index > 0) {
                label.name = `${label.name} ${index + 1}`;
            }
        });
    }

    return labels;
}

export const GIT_STYLES: Record<GitMark, { name: string; tooltip: string }> = {
    M: {
        name: 'text-amber-600 dark:text-amber-400',
        tooltip: 'titlebar_tabs.git_modified',
    },
    D: {
        name: 'text-red-600 line-through dark:text-red-400',
        tooltip: 'titlebar_tabs.git_deleted',
    },
    A: {
        name: 'text-green-600 dark:text-green-400',
        tooltip: 'titlebar_tabs.git_added',
    },
    U: {
        name: 'text-green-600 dark:text-green-400',
        tooltip: 'titlebar_tabs.git_untracked',
    },
};

export function splitChatOfTab(
    tab: WorkbenchTab,
    title: string,
): SplitChat | null {
    if (tab.kind === 'chat') {
        return tab.conversation === null
            ? null
            : { workspace: tab.root, conversation: tab.conversation, title };
    }

    return {
        workspace: tab.root,
        conversation: paneIdOfTab(tab.root, tab.key),
        title,
    };
}

export function TabIcon({ tab }: { tab: WorkbenchTab }) {
    if (tab.kind === 'file') {
        return <FileIcon name={fileName(tab.path)} className="size-4" />;
    }

    if (tab.kind === 'terminal') {
        return (
            <SquareTerminal
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
            />
        );
    }

    const Icon = tab.cli === null ? MessageSquare : CLI_ICONS[tab.cli];

    return <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
}

export type TabGroup = {
    members: { tab: WorkbenchTab; tile: GridTile }[];
    isShown: boolean;
};

export const GROUP_KEY = 'group';

export const TAB_TRANSITION =
    'transition-[color,background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none';

export const TAB_ICON_BUTTON =
    'flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-[color,background-color,opacity] duration-150 hover:bg-accent hover:text-foreground motion-reduce:transition-none';

export const isInside = (element: Element | null, x: number, y: number) => {
    const box = element?.getBoundingClientRect();

    return (
        box !== undefined &&
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom
    );
};
