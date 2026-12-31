import {
    BookOpen,
    FlaskConical,
    GitCompareArrows,
    Sparkles,
    type LucideIcon,
} from 'lucide-react';
import { t } from '@/lib/i18n';

export type DeveloperStarter = {
    text: string;
    icon: LucideIcon;
    title: string;
    description: string;
    color: string;
};

export function developerStarters(
    projectName: string,
    changedCount: number,
): DeveloperStarter[] {
    return [
        ...(changedCount > 0
            ? [
                  {
                      text: t('chat_panel.starter_review_changes'),
                      icon: GitCompareArrows,
                      title: t('chat_panel.suggestion_review'),
                      description: t('chat_panel.suggestion_review_hint'),
                      color: 'text-emerald-600 dark:text-emerald-400',
                  },
              ]
            : []),
        {
            text: t('chat_panel.starter_explain', { project: projectName }),
            icon: BookOpen,
            title: t('chat_panel.suggestion_explain'),
            description: t('chat_panel.suggestion_explain_hint', {
                project: projectName,
            }),
            color: 'text-sky-600 dark:text-sky-400',
        },
        {
            text: t('chat_panel.starter_checks'),
            icon: FlaskConical,
            title: t('chat_panel.suggestion_checks'),
            description: t('chat_panel.suggestion_checks_hint'),
            color: 'text-violet-600 dark:text-violet-400',
        },
        {
            text: t('chat_panel.starter_instructions'),
            icon: Sparkles,
            title: t('chat_panel.suggestion_instructions'),
            description: t('chat_panel.suggestion_instructions_hint'),
            color: 'text-amber-600 dark:text-amber-400',
        },
    ];
}
