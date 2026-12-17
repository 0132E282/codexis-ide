import { Columns2, MoreHorizontal, Trash2 } from 'lucide-react';
import { memo } from 'react';
import { Button } from '@/components/ui/button';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ChatConversation, Subagent } from '@/lib/ide';
import { beginSplitDrag } from '@/lib/split-drag';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';

const NO_SUBAGENTS: Subagent[] = [];

export const SidebarConversationItem = memo(function SidebarConversationItem({
    conversation,
    isCurrent,
    activeRoot,
    onOpenConversation,
    onDeleteConversation,
    onOpenInSplit,
    subagents = NO_SUBAGENTS,
    onOpenSubagent,
}: {
    conversation: ChatConversation;
    isCurrent: boolean;
    activeRoot: string | null;
    onOpenConversation: (id: number) => void;
    onDeleteConversation: (id: number) => void;
    onOpenInSplit: (root: string, conversation: number, title: string) => void;
    subagents?: Subagent[];
    onOpenSubagent: (id: string) => void;
}) {
    const canSplit = activeRoot !== null;
    const openInSplit = () => {
        if (activeRoot !== null) {
            onOpenInSplit(activeRoot, conversation.id, conversation.title);
        }
    };

    return (
        <li>
            <ContextMenu>
                <ContextMenuTrigger asChild disabled={!canSplit}>
                    <div className="group/chat relative">
                        <button
                            type="button"
                            aria-current={isCurrent}
                            title={conversation.title}
                            onPointerDown={(event) => {
                                if (activeRoot !== null) {
                                    beginSplitDrag(event, {
                                        kind: 'chat',
                                        chat: {
                                            workspace: activeRoot,
                                            conversation: conversation.id,
                                            title: conversation.title,
                                        },
                                    });
                                }
                            }}
                            onClick={() => onOpenConversation(conversation.id)}
                            className={cn(
                                'flex w-full items-center rounded-sm py-1.5 pr-14 pl-2.5 text-left text-sm text-muted-foreground transition-colors duration-150 hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                                isCurrent && 'bg-accent/60 text-foreground',
                            )}
                        >
                            <span className="truncate">
                                {conversation.title ||
                                    t('sidebar.conversation')}
                            </span>
                        </button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={t('chat_split.more_actions')}
                                    title={t('chat_split.more_actions')}
                                    disabled={!canSplit}
                                    className="absolute top-1/2 right-7 -translate-y-1/2 text-muted-foreground opacity-0 transition-opacity duration-150 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 motion-reduce:transition-none"
                                >
                                    <MoreHorizontal aria-hidden="true" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={openInSplit}>
                                    <Columns2 aria-hidden="true" />
                                    {t('chat_split.open_in_split')}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t('sidebar.delete_conversation')}
                            title={t('sidebar.delete_conversation')}
                            onClick={() =>
                                onDeleteConversation(conversation.id)
                            }
                            className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground opacity-0 transition-opacity duration-150 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 hover:text-destructive focus-visible:opacity-100 motion-reduce:transition-none"
                        >
                            <Trash2 aria-hidden="true" />
                        </Button>
                    </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                    <ContextMenuItem onSelect={openInSplit}>
                        <Columns2 aria-hidden="true" />
                        {t('chat_split.open_in_split')}
                    </ContextMenuItem>
                </ContextMenuContent>
            </ContextMenu>
            {subagents.length > 0 && (
                <ul className="mt-0.5 ml-4 space-y-0.5 border-l border-sidebar-border pl-1.5">
                    {subagents.map((subagent) => (
                        <li key={subagent.id}>
                            <button
                                type="button"
                                title={subagent.label}
                                onClick={() => onOpenSubagent(subagent.id)}
                                className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1 text-left text-xs text-muted-foreground transition-colors duration-150 hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'size-1.5 shrink-0 rounded-full',
                                        subagent.done
                                            ? 'bg-muted-foreground/50'
                                            : 'animate-pulse bg-primary',
                                    )}
                                />
                                <span className="truncate">
                                    {subagent.label}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </li>
    );
});
