import { Code2 } from 'lucide-react';
import { ChangesSummaryChip } from '@/components/shell/changes-summary-chip';
import { ContextPanel } from '@/components/shell/context-panel';
import type { ContextUsage } from '@/components/shell/context-panel';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export function ChatHeaderActions({
    onOpenInVscode,
    railOpen,
    onToggleRail,
    contextUsage,
    root,
    onOpenChanges,
}: {
    onOpenInVscode: () => void;
    railOpen?: boolean;
    onToggleRail?: () => void;
    contextUsage?: ContextUsage | null;
    root?: string;
    onOpenChanges?: () => void;
}) {
    return (
        <div className="flex items-center gap-0.5 pl-1">
            {root !== undefined && (
                <ChangesSummaryChip root={root} onOpenChanges={onOpenChanges} />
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
