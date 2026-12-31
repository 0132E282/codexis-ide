import { useContext, useRef, useState, type ReactNode } from 'react';
import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Lightbulb,
    X,
} from 'lucide-react';
import logo from '@/assets/logo.png';
import { ChatStartUsage } from '@/components/shell/chat/chat-start-usage';
import { WorkspaceShortcuts } from '@/components/shell/developer/developer-actions';
import { developerStarters } from '@/components/shell/developer/developer-starters';
import { ProjectStatus } from '@/components/shell/developer/project-status';
import { useProjectContext } from '@/components/shell/developer/use-project-context';
import { DeveloperPanelContext } from '@/contexts/developer-panel-context';
import type { AgentCli } from '@/lib/ide';
import { t } from '@/lib/i18n';

const COLUMN = 'mx-auto w-[calc(100%_-_2rem)] max-w-3xl';

const TOOL_CARD =
    'grid grid-cols-[1fr_auto] content-start items-center gap-x-2 gap-y-2.5 rounded-[12px] border-border bg-card p-3 font-medium leading-5 [overflow-wrap:anywhere] hover:border-primary/50 hover:bg-accent has-[>svg]:px-3 dark:border-border dark:bg-card dark:hover:bg-accent [&>svg]:size-7 [&>svg]:rounded-[6px] [&>svg]:bg-primary/10 [&>svg]:p-1.5 [&>svg]:text-primary [&>span:first-of-type]:col-span-full [&>span:first-of-type]:row-start-2';

export function StartScreen({
    root,
    projectName,
    projectSelector,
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
    projectSelector?: ReactNode;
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
    const [isToolsOpen, setIsToolsOpen] = useState(true);

    const starters = developerStarters(projectName, context.files?.length ?? 0);

    const carousel = useRef<HTMLDivElement>(null);
    const moveCarousel = (direction: number) => {
        const list = carousel.current;
        if (!list) return;
        const end = list.scrollWidth - list.clientWidth;
        const step =
            list.children[1].getBoundingClientRect().left -
            list.children[0].getBoundingClientRect().left;
        const next = list.scrollLeft + direction * step;
        list.scrollTo({ left: next < -1 ? end : next > end + 1 ? 0 : next });
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-6">
            <div className="my-auto flex w-full flex-col gap-2">
                {!isVoiceActive && (
                    <div
                        className={`${COLUMN} flex flex-col items-center gap-2 pb-12`}
                    >
                        <img
                            src={logo}
                            alt=""
                            className="size-12 shrink-0 rounded-2xl"
                        />
                        <span className="text-xl font-semibold tracking-tight">
                            Codexis IDE
                        </span>
                    </div>
                )}
                {showsExtras && (cli === 'claude' || cli === 'codex') && (
                    <div className={`${COLUMN} empty:hidden`}>
                        <ChatStartUsage cli={cli} compact />
                    </div>
                )}
                {!isVoiceActive && (
                    <header className={`${COLUMN} @container`}>
                        <div className="flex flex-col gap-1 pb-1 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-3">
                            <div
                                className="flex min-w-0 items-center gap-2"
                                title={root}
                            >
                                {projectSelector ? (
                                    <div className="min-w-0 [&>div]:mt-0 [&>div]:px-0 [&_button]:px-1.5 [&_button]:font-semibold [&_button]:text-foreground">
                                        {projectSelector}
                                    </div>
                                ) : (
                                    <h1 className="truncate text-base font-semibold">
                                        {projectName}
                                    </h1>
                                )}
                            </div>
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
                    <section className={`${COLUMN} @container relative`}>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                aria-expanded={isToolsOpen}
                                onClick={() =>
                                    setIsToolsOpen((open) => !open)
                                }
                                className="flex flex-1 cursor-pointer items-center gap-2 rounded-lg py-2 text-left text-sm font-medium transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
                            >
                                <Lightbulb
                                    aria-hidden="true"
                                    className="size-4 fill-amber-300 text-amber-500"
                                />
                                {t('chat_panel.project_tools')}
                            </button>
                            <div
                                className={`flex transition-opacity duration-200 motion-reduce:transition-none ${
                                    isToolsOpen
                                        ? 'opacity-100'
                                        : 'pointer-events-none opacity-0'
                                } ${starters.length === 3 ? '@2xl:hidden' : ''}`}
                                aria-hidden={!isToolsOpen}
                            >
                                <button
                                    type="button"
                                    tabIndex={isToolsOpen ? 0 : -1}
                                    aria-label={t(
                                        'chat_panel.suggestion_previous',
                                    )}
                                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                    onClick={() => moveCarousel(-1)}
                                >
                                    <ChevronLeft
                                        aria-hidden="true"
                                        className="size-4"
                                    />
                                </button>
                                <button
                                    type="button"
                                    tabIndex={isToolsOpen ? 0 : -1}
                                    aria-label={t('chat_panel.suggestion_next')}
                                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                    onClick={() => moveCarousel(1)}
                                >
                                    <ChevronRight
                                        aria-hidden="true"
                                        className="size-4"
                                    />
                                </button>
                            </div>
                            <button
                                type="button"
                                aria-expanded={isToolsOpen}
                                aria-label={t('chat_panel.project_tools')}
                                onClick={() =>
                                    setIsToolsOpen((open) => !open)
                                }
                                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            >
                                {isToolsOpen ? (
                                    <X aria-hidden="true" className="size-4" />
                                ) : (
                                    <ChevronDown
                                        aria-hidden="true"
                                        className="size-4"
                                    />
                                )}
                            </button>
                        </div>
                        <div
                            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                                isToolsOpen
                                    ? 'grid-rows-[1fr] opacity-100'
                                    : 'grid-rows-[0fr] opacity-0'
                            }`}
                            aria-hidden={!isToolsOpen}
                        >
                            <div className="overflow-hidden">
                                <div className="flex flex-col gap-3 pt-1">
                                    <div
                                        ref={carousel}
                                        data-testid="chat-empty-starters"
                                        className="grid snap-x snap-mandatory auto-cols-[100%] grid-flow-col gap-3 overflow-x-auto motion-safe:scroll-smooth [scrollbar-width:none] @md:auto-cols-[calc((100%_-_0.75rem)/2)] @2xl:auto-cols-[calc((100%_-_1.5rem)/3)] [&::-webkit-scrollbar]:hidden"
                                    >
                                        {starters.map(
                                            ({
                                                text,
                                                icon: Icon,
                                                title,
                                                description,
                                                color,
                                            }) => (
                                                <button
                                                    type="button"
                                                    tabIndex={
                                                        isToolsOpen ? 0 : -1
                                                    }
                                                    key={text}
                                                    onClick={() =>
                                                        onPickStarter(text)
                                                    }
                                                    title={text}
                                                    className="group/card flex min-h-36 min-w-0 snap-start flex-col rounded-[12px] border border-border/40 bg-card p-4 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring dark:bg-muted dark:hover:bg-accent"
                                                >
                                                    <span className="mb-3 flex w-full items-center justify-between">
                                                        <Icon
                                                            aria-hidden="true"
                                                            className={`size-5 ${color}`}
                                                        />
                                                        <span className="rounded-full border border-border px-3 py-1 text-xs font-medium group-hover/card:bg-background">
                                                            {t(
                                                                'chat_panel.suggestion_try',
                                                            )}
                                                        </span>
                                                    </span>
                                                    <span className="font-medium">
                                                        {title}
                                                    </span>
                                                    <span className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">
                                                        {description}
                                                    </span>
                                                </button>
                                            ),
                                        )}
                                    </div>
                                    <nav
                                        aria-label={t(
                                            'chat_panel.quick_actions',
                                        )}
                                        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2 empty:hidden"
                                    >
                                        <WorkspaceShortcuts
                                            className={TOOL_CARD}
                                            onOpenTerminal={onOpenTerminal}
                                            onOpenChanges={onOpenChanges}
                                            onFindFile={onFindFile}
                                        />
                                    </nav>
                                </div>
                            </div>
                        </div>
                    </section>
                )}
            </div>
        </div>
    );
}
