import {
    Database,
    Files,
    GitCompareArrows,
    GitPullRequest,
    History,
    LayoutGrid,
    ListChecks,
    MessagesSquare,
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
