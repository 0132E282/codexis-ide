import {
    Files,
    GitPullRequest,
    Smartphone,
    type LucideIcon,
} from 'lucide-react';
import { t } from '@/lib/i18n';

const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
export const shortcut = (key: string, shift = false) =>
    IS_MAC
        ? `⌘${shift ? '⇧' : ''}${key}`
        : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

export type PanelChoice = 'changes' | 'files' | 'pull_requests' | 'mobile';

export const PANEL_CHOICES: {
    id: PanelChoice;
    icon: LucideIcon;
    label: () => string;
    shortcut?: string;
}[] = [
    {
        id: 'files',
        icon: Files,
        label: () => t('titlebar_tabs.files_changes'),
    },
    {
        id: 'pull_requests',
        icon: GitPullRequest,
        label: () => t('github_pr.title'),
    },
    {
        id: 'mobile',
        icon: Smartphone,
        label: () => t('common.connect_phone'),
    },
];

export const RIGHT_PANE_MENU_CHOICES = PANEL_CHOICES;

export const panelChoiceOf = (id: PanelChoice) =>
    PANEL_CHOICES.find((choice) => choice.id === id) ?? PANEL_CHOICES[0];
