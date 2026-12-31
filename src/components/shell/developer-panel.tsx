import { Globe, Plug, X } from 'lucide-react';
import { Collapsible } from 'radix-ui';
import type { ReactNode } from 'react';
import { ChatStartUsage } from '@/components/shell/chat/chat-start-usage';
import {
    ActionButton,
    StarterButtons,
    WorkspaceShortcuts,
} from '@/components/shell/developer/developer-actions';
import { developerStarters } from '@/components/shell/developer/developer-starters';
import { ProjectStatus } from '@/components/shell/developer/project-status';
import { useProjectContext } from '@/components/shell/developer/use-project-context';
import { Button } from '@/components/ui/button';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import type { AgentCli } from '@/lib/ide';
import { t } from '@/lib/i18n';

const WIDTH_STORAGE_KEY = 'ide.width.developer';
const DEFAULT_WIDTH = 320;
const MIN_WIDTH = 240;
const MAX_WIDTH = 480;
const MAX_LISTED_FILES = 20;
const STATUS_COLOR = {
    M: 'text-amber-600 dark:text-amber-400',
    A: 'text-green-600 dark:text-green-400',
    D: 'text-red-600 dark:text-red-400',
};

type ProjectActions = {
    onStarter: (text: string) => void;
    onOpenFile: (path: string) => void;
    onOpenTerminal: () => void;
    onOpenChanges: () => void;
    onFindFile: () => void;
};

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section aria-label={title} className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">
                {title}
            </h3>
            {children}
        </section>
    );
}

function ProjectSections({
    root,
    name,
    cli,
    onStarter,
    onOpenFile,
    onOpenTerminal,
    onOpenChanges,
    onFindFile,
    tools,
}: ProjectActions & {
    root: string;
    name: string;
    cli: AgentCli;
    tools: ReactNode;
}) {
    const context = useProjectContext(root, true);
    const files = context.files ?? [];

    return (
        <>
            <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{name}</p>
                <p
                    className="truncate text-xs text-muted-foreground"
                    title={root}
                >
                    {root}
                </p>
                <ProjectStatus
                    root={root}
                    context={context}
                    onOpenChanges={onOpenChanges}
                />
            </div>
            {files.length > 0 && (
                <Section title={t('developer.changed_files')}>
                    <ul>
                        {files.slice(0, MAX_LISTED_FILES).map((file) => (
                            <li key={file.path}>
                                <button
                                    type="button"
                                    title={file.path}
                                    onClick={() =>
                                        file.status === 'D'
                                            ? onOpenChanges()
                                            : onOpenFile(file.path)
                                    }
                                    className="flex h-7 w-full min-w-0 items-center gap-2 rounded-[0.75rem] px-1 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    <span
                                        className={`w-3 shrink-0 font-mono ${STATUS_COLOR[file.status]}`}
                                    >
                                        {file.status}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                        {file.path.split('/').pop()}
                                        <span className="ml-2 text-muted-foreground">
                                            {file.path
                                                .split('/')
                                                .slice(0, -1)
                                                .join('/')}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    {files.length > MAX_LISTED_FILES && (
                        <Button
                            type="button"
                            variant="link"
                            size="sm"
                            onClick={onOpenChanges}
                            className="h-7 justify-start px-1 text-xs"
                        >
                            {t('developer.more_files', {
                                count: files.length - MAX_LISTED_FILES,
                            })}
                        </Button>
                    )}
                </Section>
            )}
            <Section title={t('developer.quick_tasks')}>
                <StarterButtons
                    starters={developerStarters(name, files.length)}
                    onPick={onStarter}
                />
            </Section>
            <Section title={t('developer.tools')}>
                <WorkspaceShortcuts
                    onOpenTerminal={onOpenTerminal}
                    onOpenChanges={onOpenChanges}
                    onFindFile={onFindFile}
                />
                {tools}
            </Section>
            {(cli === 'claude' || cli === 'codex') && (
                <ChatStartUsage cli={cli} />
            )}
        </>
    );
}

export function DeveloperPanel({
    isVisible,
    project,
    cli,
    onClose,
    onOpenBrowser,
    onOpenConnections,
    ...actions
}: ProjectActions & {
    isVisible: boolean;
    project: { root: string; name: string } | null;
    cli: AgentCli;
    onClose: () => void;
    onOpenBrowser: () => void;
    onOpenConnections: () => void;
}) {
    const { width, handleProps } = useResizableWidth(
        WIDTH_STORAGE_KEY,
        DEFAULT_WIDTH,
        MIN_WIDTH,
        MAX_WIDTH,
    );
    const tools = (
        <>
            <ActionButton
                icon={Globe}
                label={t('browser.title')}
                onClick={onOpenBrowser}
            />
            <ActionButton
                icon={Plug}
                label={t('developer.connections')}
                onClick={onOpenConnections}
            />
        </>
    );

    return (
        <Collapsible.Root open={isVisible} asChild>
            <aside
                inert={!isVisible}
                data-testid="developer-panel"
                aria-label={t('developer.title')}
                style={{
                    width,
                    marginRight: isVisible ? 0 : `max(-${width}px, -70%)`,
                }}
                className="invisible max-w-[70%] shrink-0 transition-[margin-right,translate,visibility] duration-200 ease-out motion-reduce:transition-none data-[state=open]:visible max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:right-0 max-[900px]:z-30 max-[900px]:mr-0! max-[900px]:bg-background max-[900px]:data-[state=closed]:translate-x-full"
            >
                <Collapsible.Content className="flex h-full border-l border-border motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:duration-200 motion-safe:data-[state=closed]:fade-out-0">
                    <div
                        {...handleProps}
                        aria-label={t('developer.resize')}
                        className="w-1.5 shrink-0 cursor-col-resize touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none data-[dragging=true]:bg-primary/60"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border pr-2 pl-1.5">
                            <h2 className="truncate text-sm font-medium">
                                {t('developer.title')}
                            </h2>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                title={t('developer.close')}
                                aria-label={t('developer.close')}
                                onClick={onClose}
                                className="shrink-0 text-muted-foreground"
                            >
                                <X aria-hidden="true" className="size-4" />
                            </Button>
                        </div>
                        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-3 pr-3 pl-1.5">
                            {project === null ? (
                                <>
                                    <p className="text-xs text-muted-foreground">
                                        {t('developer.no_project')}
                                    </p>
                                    <Section title={t('developer.tools')}>
                                        {tools}
                                    </Section>
                                </>
                            ) : (
                                <ProjectSections
                                    key={project.root}
                                    root={project.root}
                                    name={project.name}
                                    cli={cli}
                                    tools={tools}
                                    {...actions}
                                />
                            )}
                        </div>
                    </div>
                </Collapsible.Content>
            </aside>
        </Collapsible.Root>
    );
}
