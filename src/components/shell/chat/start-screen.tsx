import { useContext, useRef, type ReactNode } from 'react';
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
    'grid grid-cols-[1fr_auto] content-start items-center gap-x-2 gap-y-2.5 rounded-xl border-border bg-card p-3 font-medium leading-5 [overflow-wrap:anywhere] hover:border-primary/50 hover:bg-accent has-[>svg]:px-3 dark:border-border dark:bg-card dark:hover:bg-accent [&>svg]:size-7 [&>svg]:rounded-lg [&>svg]:bg-primary/10 [&>svg]:p-1.5 [&>svg]:text-primary [&>span:first-of-type]:col-span-full [&>span:first-of-type]:row-start-2';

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
                                <img
                                    src={logo}
                                    alt=""
                                    className="size-8 shrink-0 rounded-lg"
                                />
                                {projectSelector ? (
                                    <div className="min-w-0 [&>div]:mt-0 [&>div]:px-0 [&_button]:px-1.5 [&_button]:font-semibold [&_button]:text-foreground [&_button>svg:first-child]:hidden">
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
                    <details
                        open
                        className={`${COLUMN} group/tools @container relative`}
                    >
                        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-medium hover:text-primary focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                            <Lightbulb
                                aria-hidden="true"
                                className="size-4 fill-amber-300 text-amber-500"
                            />
                            {t('chat_panel.project_tools')}
                            <ChevronDown
                                aria-hidden="true"
                                className="ml-auto size-4 group-open/tools:hidden"
                            />
                            <X
                                aria-hidden="true"
                                className="ml-auto hidden size-4 text-muted-foreground group-open/tools:block"
                            />
                        </summary>
                        <div className="flex flex-col gap-3 pt-1">
                            <div
                                className={`absolute top-1 right-7 flex ${starters.length === 3 ? '@2xl:hidden' : ''}`}
                            >
                                <button
                                    type="button"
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
                                            key={text}
                                            onClick={() => onPickStarter(text)}
                                            title={text}
                                            className="group/card flex min-h-36 min-w-0 snap-start flex-col rounded-3xl border border-border/40 bg-card p-4 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring dark:bg-muted dark:hover:bg-accent"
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
                                aria-label={t('chat_panel.quick_actions')}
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
                    </details>
                )}
            </div>
        </div>
    );
}
