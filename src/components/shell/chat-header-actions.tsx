import { Code2, Pin, PinOff } from 'lucide-react';
import { ContextPanel } from '@/components/shell/context-panel';
import type { ContextUsage } from '@/components/shell/context-panel';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export function ChatHeaderActions({
    onOpenInVscode,
    conversationId,
    isConversationPinned,
    onToggleConversationPin,
    railOpen,
    onToggleRail,
    contextUsage,
}: {
    onOpenInVscode: () => void;
    conversationId: number | null;
    isConversationPinned: boolean;
    onToggleConversationPin: () => void;
    railOpen?: boolean;
    onToggleRail?: () => void;
    contextUsage?: ContextUsage | null;
}) {
    return (
        <div className="flex items-center gap-0.5 pl-1">
            {conversationId !== null && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={
                        isConversationPinned
                            ? t('sidebar.unpin_conversation')
                            : t('sidebar.pin_conversation')
                    }
                    title={
                        isConversationPinned
                            ? t('sidebar.unpin_conversation')
                            : t('sidebar.pin_conversation')
                    }
                    onClick={onToggleConversationPin}
                    className={
                        isConversationPinned
                            ? 'text-primary'
                            : 'text-muted-foreground'
                    }
                >
                    {isConversationPinned ? (
                        <PinOff aria-hidden="true" className="size-4" />
                    ) : (
                        <Pin aria-hidden="true" className="size-4" />
                    )}
                </Button>
            )}
            {onToggleRail !== undefined && (
                <ContextPanel
                    usage={contextUsage ?? null}
                    railOpen={railOpen === true}
                    onClick={onToggleRail}
                />
            )}
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('common.open_in_vs_code')}
                title={t('common.open_in_vs_code')}
                onClick={onOpenInVscode}
                className="text-muted-foreground transition-[color,background-color,transform] duration-150 ease-out active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
            >
                <Code2 aria-hidden="true" className="size-4" />
            </Button>
        </div>
    );
}
