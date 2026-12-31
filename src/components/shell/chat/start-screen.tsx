import { useContext, type ReactNode } from 'react';
import logo from '@/assets/logo.png';
import { ChatStartUsage } from '@/components/shell/chat/chat-start-usage';
import {
    StarterButtons,
    WorkspaceShortcuts,
} from '@/components/shell/developer/developer-actions';
import { developerStarters } from '@/components/shell/developer/developer-starters';
import { ProjectStatus } from '@/components/shell/developer/project-status';
import { useProjectContext } from '@/components/shell/developer/use-project-context';
import { DeveloperPanelContext } from '@/contexts/developer-panel-context';
import type { AgentCli } from '@/lib/ide';
import { t } from '@/lib/i18n';

const COMPACT_ACTIONS =
    '[&>button]:min-h-7 [&>button]:rounded-md [&>button]:px-2 [&>button]:py-1 [&>button]:gap-1.5';

const COLUMN = 'mx-auto w-[calc(100%_-_2rem)] max-w-3xl';

export function StartScreen({
    root,
    projectName,
    isActive,
    isVoiceActive,
    cli,
    composer,
    onPickStarter,
    onOpenTerminal,
    onOpenChanges,
    onFindFile,
}: {
    root: string;
    projectName: string;
    isActive: boolean;
    isVoiceActive: boolean;
    cli: AgentCli;
    composer: ReactNode;
    onPickStarter: (text: string) => void;
    onOpenTerminal?: () => void;
    onOpenChanges?: () => void;
    onFindFile?: () => void;
}) {
    const context = useProjectContext(root, isActive);
    const isPanelOpen = useContext(DeveloperPanelContext) && isActive;
    const showsExtras = !isVoiceActive && !isPanelOpen;

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-6">
            <div className="my-auto flex w-full flex-col gap-2">
                {!isVoiceActive && (
                    <header className={`${COLUMN} flex items-center gap-3`}>
                        <img src={logo} alt="" className="size-9 shrink-0" />
                        <div className="min-w-0 flex-1">
                            <h1
                                className="truncate text-base font-semibold"
                                title={root}
                            >
                                {projectName}
                            </h1>
                            {!isPanelOpen && (
                                <ProjectStatus
                                    root={root}
                                    context={context}
                                    onOpenChanges={onOpenChanges}
                                />
                            )}
                        </div>
                    </header>
                )}
                <div className="w-full">{composer}</div>
                {showsExtras && (
                    <details className={COLUMN}>
                        <summary className="w-fit cursor-pointer rounded-sm px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-ring">
                            {t('chat_panel.project_tools')}
                        </summary>
                        <div className="mt-1 flex flex-col gap-1.5">
                            <div
                                data-testid="chat-empty-starters"
                                className={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-1 ${COMPACT_ACTIONS}`}
                            >
                                <StarterButtons
                                    starters={developerStarters(
                                        projectName,
                                        context.files?.length ?? 0,
                                    )}
                                    onPick={onPickStarter}
                                />
                            </div>
                            <nav
                                aria-label={t('chat_panel.quick_actions')}
                                className={`flex flex-wrap gap-1 ${COMPACT_ACTIONS} [&>button]:w-auto [&>button]:border-transparent [&>button]:bg-transparent [&>button]:shadow-none`}
                            >
                                <WorkspaceShortcuts
                                    onOpenTerminal={onOpenTerminal}
                                    onOpenChanges={onOpenChanges}
                                    onFindFile={onFindFile}
                                />
                            </nav>
                            {(cli === 'claude' || cli === 'codex') && (
                                <ChatStartUsage cli={cli} compact />
                            )}
                        </div>
                    </details>
                )}
            </div>
        </div>
    );
}
