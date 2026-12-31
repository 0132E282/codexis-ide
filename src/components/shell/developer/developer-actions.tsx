import { Files, Search, Terminal, type LucideIcon } from 'lucide-react';
import type { DeveloperStarter } from '@/components/shell/developer/developer-starters';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
const MODIFIER = IS_MAC ? '⌘' : 'Ctrl';
const SHIFT = IS_MAC ? '⇧' : 'Shift';
const ARIA_MODIFIER = IS_MAC ? 'Meta' : 'Control';

export function ActionButton({
    icon: Icon,
    label,
    keys,
    keyShortcuts,
    onClick,
    className,
}: {
    icon: LucideIcon;
    label: string;
    keys?: string[];
    keyShortcuts?: string;
    onClick: () => void;
    className?: string;
}) {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            aria-keyshortcuts={keyShortcuts}
            onClick={onClick}
            className={cn(
                'h-auto min-h-9 rounded-[1.25rem] w-full min-w-0 justify-start gap-2 px-4 py-1.5 text-left text-xs font-normal whitespace-normal',
                className,
            )}
        >
            <Icon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1">{label}</span>
            {keys !== undefined && (
                <span aria-hidden="true" className="flex shrink-0 gap-0.5">
                    {keys.map((key) => (
                        <kbd
                            key={key}
                            className="inline-flex h-5 min-w-5 items-center justify-center rounded-[0.5rem] border border-border/70 bg-muted/40 px-1 font-mono text-[10px] leading-none text-muted-foreground"
                        >
                            {key}
                        </kbd>
                    ))}
                </span>
            )}
        </Button>
    );
}

export function WorkspaceShortcuts({
    onOpenTerminal,
    onOpenChanges,
    onFindFile,
    className,
}: {
    className?: string;
    onOpenTerminal?: () => void;
    onOpenChanges?: () => void;
    onFindFile?: () => void;
}) {
    return (
        <>
            {onOpenTerminal && (
                <ActionButton
                    className={className}
                    icon={Terminal}
                    label={t('workspace_pane.mobile_terminal')}
                    keys={[MODIFIER, 'T']}
                    keyShortcuts={`${ARIA_MODIFIER}+T`}
                    onClick={onOpenTerminal}
                />
            )}
            {onOpenChanges && (
                <ActionButton
                    className={className}
                    icon={Files}
                    label={t('workspace_pane.mobile_changes')}
                    keys={[MODIFIER, SHIFT, 'G']}
                    keyShortcuts={`${ARIA_MODIFIER}+Shift+G`}
                    onClick={onOpenChanges}
                />
            )}
            {onFindFile && (
                <ActionButton
                    className={className}
                    icon={Search}
                    label={t('quick_open.find_file')}
                    keys={[MODIFIER, 'P']}
                    keyShortcuts={`${ARIA_MODIFIER}+P`}
                    onClick={onFindFile}
                />
            )}
        </>
    );
}

export function StarterButtons({
    starters,
    onPick,
    className,
}: {
    className?: string;
    starters: DeveloperStarter[];
    onPick: (text: string) => void;
}) {
    return starters.map(({ text, icon }) => (
        <ActionButton
            key={text}
            className={className}
            icon={icon}
            label={text}
            onClick={() => onPick(text)}
        />
    ));
}
