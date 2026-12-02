import { Code2 } from 'lucide-react';
import { ContextPanel } from '@/components/shell/context-panel';
import type { ContextUsage } from '@/components/shell/context-panel';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

/** The buttons at the right end of a chat header, shared by a single chat and the chat grid: the session rail (the context ring) and VS Code. Terminals, files and the panels open from the titlebar strip's "+" menu; the context totals are on the Statistics page. */
export function ChatHeaderActions({
    onOpenInVscode,
    railOpen,
    onToggleRail,
    contextUsage,
}: {
    onOpenInVscode: () => void;
    /** The session rail is open (the button is its toggle). */
    railOpen?: boolean;
    onToggleRail?: () => void;
    /** The context the chat has used (null until a turn reports it), shown by the rail toggle. */
    contextUsage?: ContextUsage | null;
}) {
    return (
        <div className="flex items-center gap-0.5 pl-1">
            {/* * The context ring and its share is the session rail toggle, as before: hovering it shows the token breakdown. */}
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
                className="text-muted-foreground"
            >
                <Code2 aria-hidden="true" className="size-4" />
            </Button>
        </div>
    );
}
