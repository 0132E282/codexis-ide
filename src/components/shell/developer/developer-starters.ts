import {
    BookOpen,
    FlaskConical,
    GitCompareArrows,
    Sparkles,
    type LucideIcon,
} from 'lucide-react';
import { t } from '@/lib/i18n';

export type DeveloperStarter = { text: string; icon: LucideIcon };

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
                  },
              ]
            : []),
        {
            text: t('chat_panel.starter_explain', { project: projectName }),
            icon: BookOpen,
        },
        { text: t('chat_panel.starter_checks'), icon: FlaskConical },
        { text: t('chat_panel.starter_instructions'), icon: Sparkles },
    ];
}
