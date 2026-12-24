import { MODELS } from '@/components/shell/chat/cli-options';
import { t } from '@/lib/i18n';
import type { AgentCli } from '@/lib/ide';
import type { SplitChat } from '@/lib/split-layout';
import { paneIdOfTab } from '@/lib/workbench-tabs';
import type { GitMark, WorkbenchTab } from '@/lib/workbench-tabs';

const CLI_NAMES: Record<AgentCli, string> = {
    claude: 'Claude',
    codex: 'Codex',
    ollama: 'Ollama',
    antigravity: 'Antigravity',
    openclaw: 'OpenClaw',
};

export function shortProjectName(name: string) {
    return name.length > 16 ? name.replace(/^[^-_\s]+[-_\s]/, '') : name;
}

const modelLabelOf = (cli: AgentCli, model: string | null) =>
    model === null
        ? CLI_NAMES[cli]
        : (MODELS[cli].find((option) => option.value === model)?.label ??
          model);

export const fileName = (path: string) => path.split('/').pop() ?? path;
const parentFolder = (path: string) => path.split('/').slice(-2, -1)[0] ?? '';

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
        return {
            workspace: tab.root,
            conversation: tab.conversation ?? 0,
            title,
        };
    }

    return {
        workspace: tab.root,
        conversation: paneIdOfTab(tab.root, tab.key),
        title,
    };
}
