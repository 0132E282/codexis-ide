import {
    ExternalLink,
    LayoutPanelLeft,
    Maximize2,
    PanelBottom,
    PanelLeft,
    PanelRight,
    PanelTop,
    PictureInPicture2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type {
    DockedPlacement,
    PanelPlacement,
} from '@/hooks/use-panel-placement';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const MOVES: {
    placement: DockedPlacement;
    icon: LucideIcon;
    labelKey: string;
}[] = [
    { placement: 'left', icon: PanelLeft, labelKey: 'panel_menu.left' },
    {
        placement: 'right',
        icon: PanelRight,
        labelKey: 'panel_menu.right',
    },
    { placement: 'top', icon: PanelTop, labelKey: 'panel_menu.top' },
    {
        placement: 'bottom',
        icon: PanelBottom,
        labelKey: 'panel_menu.bottom',
    },
];

const SEGMENTED_ROW = 'grid auto-cols-fr grid-flow-col gap-1.5 px-2 pb-2';

function PlacementItem({
    active,
    icon: Icon,
    label,
    className,
    onSelect,
}: {
    active: boolean;
    icon: LucideIcon;
    label: string;
    className?: string;
    onSelect: () => void;
}) {
    return (
        <DropdownMenuItem
            aria-label={label}
            aria-checked={active}
            role="menuitemradio"
            title={label}
            onSelect={onSelect}
            className={cn(
                'group border-border h-8 justify-center rounded-md border py-0 transition-colors duration-150 motion-reduce:transition-none',
                active && 'border-primary/60 bg-primary/10 focus:bg-primary/15',
                className,
            )}
        >
            <Icon
                aria-hidden="true"
                className={
                    active
                        ? 'text-primary'
                        : 'text-muted-foreground transition-colors duration-150 group-focus:text-accent-foreground motion-reduce:transition-none'
                }
            />
        </DropdownMenuItem>
    );
}

export function PanelMenu({
    placement,
    dockedPlacement,
    floatable = false,
    edges,
    onPlacementChange,
    onOpenWindow,
    openWindowLabelKey = 'bottom_panel.open_window',
}: {
    placement: PanelPlacement;
    dockedPlacement: DockedPlacement;
    floatable?: boolean;
    edges?: readonly DockedPlacement[];
    onPlacementChange: (placement: PanelPlacement) => void;
    onOpenWindow?: () => void;
    openWindowLabelKey?: string;
}) {
    const filled = placement === 'fill';
    const floating = placement === 'float';
    const [open, setOpen] = useState(false);
    const closeTimer = useRef<number | undefined>(undefined);

    const hoverOpen = () => {
        window.clearTimeout(closeTimer.current);
        setOpen(true);
    };
    const hoverClose = () => {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = window.setTimeout(() => setOpen(false), 150);
    };

    useEffect(() => () => window.clearTimeout(closeTimer.current), []);

    return (
        <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('panel_menu.open')}
                    className="text-muted-foreground hover:bg-accent hover:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
                    onPointerEnter={hoverOpen}
                    onPointerLeave={hoverClose}
                >
                    <Maximize2 aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                className="min-w-52"
                onPointerEnter={hoverOpen}
                onPointerLeave={hoverClose}
            >
                <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-muted-foreground text-xs">
                        {t('panel_menu.move')}
                    </DropdownMenuLabel>
                    <div className={SEGMENTED_ROW}>
                        {MOVES.filter(
                            ({ placement: target }) =>
                                edges === undefined || edges.includes(target),
                        ).map(({ placement: target, icon, labelKey }) => (
                            <PlacementItem
                                key={target}
                                active={placement === target}
                                icon={icon}
                                label={t(labelKey)}
                                className={
                                    target === 'left' || target === 'right'
                                        ? 'max-sm:hidden'
                                        : undefined
                                }
                                onSelect={() => onPlacementChange(target)}
                            />
                        ))}
                        {floatable && (
                            <PlacementItem
                                active={floating}
                                icon={PictureInPicture2}
                                label={t('panel_menu.float')}
                                onSelect={() =>
                                    onPlacementChange(
                                        floating ? dockedPlacement : 'float',
                                    )
                                }
                            />
                        )}
                    </div>
                </DropdownMenuGroup>
                <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-muted-foreground text-xs">
                        {t('panel_menu.fill_and_arrange')}
                    </DropdownMenuLabel>
                    <div className={SEGMENTED_ROW}>
                        <PlacementItem
                            active={filled}
                            icon={Maximize2}
                            label={t('panel_menu.fill')}
                            onSelect={() =>
                                onPlacementChange(
                                    filled ? dockedPlacement : 'fill',
                                )
                            }
                        />
                        <PlacementItem
                            active={!filled && !floating}
                            icon={LayoutPanelLeft}
                            label={t('panel_menu.arrange')}
                            onSelect={() => onPlacementChange(dockedPlacement)}
                        />
                    </div>
                </DropdownMenuGroup>
                {onOpenWindow !== undefined && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={onOpenWindow}>
                            <ExternalLink aria-hidden="true" />
                            {t(openWindowLabelKey)}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
