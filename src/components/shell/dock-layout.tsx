import type { ReactNode } from 'react';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import type {
    DockedPlacement,
    PanelPlacement,
} from '@/hooks/use-panel-placement';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type DockPanel = {
    id: string;
    placement: PanelPlacement;
    content: ReactNode;
    open?: boolean;
    size?: number;
    fillWhenAlone?: boolean;
    underTrailing?: boolean;
};

const DEFAULT_SIZE = 320;
const MIN_SIZE = 160;
const MAX_SIZE = 960;

function DockedPanel({
    panel,
    placement,
    grow = false,
}: {
    panel: DockPanel;
    placement: DockedPlacement;
    grow?: boolean;
}) {
    const vertical = placement === 'top' || placement === 'bottom';
    const axis = vertical ? 'y' : 'x';
    const trailing = placement === 'left' || placement === 'top';
    const size = useResizableWidth(
        `ide.size.${panel.id}.${axis}`,
        panel.size ?? DEFAULT_SIZE,
        MIN_SIZE,
        MAX_SIZE,
        axis,
        trailing ? 'trailing' : 'leading',
    );

    return (
        <div
            className={cn(
                'bg-background relative flex flex-col overflow-hidden',
                grow ? 'min-h-0 flex-1' : 'shrink-0',
                vertical && 'w-full',
                placement === 'left' && 'border-r',
                placement === 'right' && 'border-l',
                placement === 'top' && 'border-b',
                placement === 'bottom' && 'border-t',
            )}
            style={
                grow
                    ? undefined
                    : vertical
                      ? { height: size.width }
                      : { width: size.width }
            }
        >
            <ResizeHandle
                label={t('dock.resize_panel')}
                horizontal={vertical}
                className={cn(
                    placement === 'left' && 'right-0 left-auto translate-x-1/2',
                    placement === 'top' && 'top-auto bottom-0 translate-y-1/2',
                )}
                {...size.handleProps}
            />
            {panel.content}
        </div>
    );
}

export function DockLayout({
    panels,
    children,
    trailing,
    trailingGrows = true,
    trailingFirst = false,
    trailingHidden = false,
    trailingEmpty = false,
}: {
    panels: DockPanel[];
    children?: ReactNode;
    trailing?: ReactNode;
    trailingGrows?: boolean;
    trailingFirst?: boolean;
    trailingHidden?: boolean;
    trailingEmpty?: boolean;
}) {
    const columnWidth = useResizableWidth(
        'ide.size.bottom-column.x',
        480,
        384,
        MAX_SIZE,
        'x',
        trailingFirst ? 'trailing' : 'leading',
    );
    const alone =
        panels.filter((panel) => panel.open !== false).length === 1 &&
        children == null;
    const effective = alone
        ? panels.map((panel) =>
              panel.fillWhenAlone
                  ? { ...panel, placement: 'fill' as const }
                  : panel,
          )
        : panels;
    const filled = effective.find(
        (panel) => panel.open !== false && panel.placement === 'fill',
    );

    const scopedBottomOpen = effective.some(
        (panel) =>
            panel.open !== false &&
            panel.placement === 'bottom' &&
            panel.underTrailing === true,
    );
    const bottomGrows = trailingEmpty && scopedBottomOpen;
    const floating = effective.filter((panel) => panel.placement === 'float');

    const docked = (placement: DockedPlacement, scoped = false) =>
        effective
            .filter(
                (panel) =>
                    panel.placement === placement &&
                    (placement !== 'bottom' ||
                        (panel.underTrailing === true) === scoped),
            )
            .map((panel) => {
                const isClosed = panel.open === false;
                const isVertical =
                    placement === 'top' || placement === 'bottom';

                return (
                    <div
                        key={panel.id}
                        inert={isClosed}
                        className={cn(
                            'grid transition-[grid-template-rows,grid-template-columns,opacity,visibility] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                            isVertical
                                ? isClosed
                                    ? 'grid-rows-[0fr]'
                                    : 'grid-rows-[1fr]'
                                : isClosed
                                  ? 'grid-cols-[0fr]'
                                  : 'grid-cols-[1fr]',
                            isClosed && 'invisible opacity-0',
                            scoped && bottomGrows && 'min-h-0 flex-1',
                            filled !== undefined && 'hidden',
                        )}
                    >
                        <div
                            className={cn(
                                'flex overflow-hidden',
                                isVertical ? 'min-h-0 flex-col' : 'min-w-0',
                            )}
                        >
                            <DockedPanel
                                panel={panel}
                                placement={placement}
                                grow={scoped && bottomGrows}
                            />
                        </div>
                    </div>
                );
            });

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-col">{docked('top')}</div>
            <div className="flex min-h-0 min-w-0 flex-1">
                <div className="flex shrink-0">{docked('left')}</div>
                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                    {children != null && (
                        <div
                            className={cn(
                                'flex min-h-0 min-w-0 flex-1',
                                filled !== undefined && 'hidden',
                            )}
                        >
                            {children}
                            <div className="relative z-20 w-0 shrink-0">
                                {floating.map((panel) => (
                                    <div
                                        key={panel.id}
                                        className={cn(
                                            'pointer-events-none absolute top-14 right-3 bottom-3 flex w-80 animate-in items-start justify-end duration-150 ease-out fade-in-0 zoom-in-95 motion-reduce:animate-none',
                                            panel.open === false && 'hidden',
                                        )}
                                    >
                                        {panel.content}
                                    </div>
                                ))}
                            </div>
                            {trailing != null && (
                                <div
                                    style={
                                        bottomGrows && !trailingGrows
                                            ? { width: columnWidth.width }
                                            : undefined
                                    }
                                    className={cn(
                                        'relative flex min-h-0 flex-col',
                                        bottomGrows &&
                                            !trailingGrows &&
                                            'max-w-full',
                                        trailingHidden && 'hidden',
                                        !trailingGrows && scopedBottomOpen
                                            ? 'min-w-96'
                                            : 'min-w-0',
                                        trailingFirst && 'order-first border-r',
                                        !trailingFirst &&
                                            !trailingGrows &&
                                            scopedBottomOpen &&
                                            '-ml-px border-l',
                                        trailingGrows ? 'flex-1' : 'shrink-0',
                                    )}
                                >
                                    {bottomGrows && !trailingGrows && (
                                        <ResizeHandle
                                            label={t('dock.resize_panel')}
                                            className={cn(
                                                'z-10',
                                                trailingFirst &&
                                                    'right-0 left-auto translate-x-1/2',
                                            )}
                                            {...columnWidth.handleProps}
                                        />
                                    )}
                                    <div
                                        className={cn(
                                            'flex min-h-0 min-w-0 flex-1',
                                            bottomGrows && 'hidden',
                                        )}
                                    >
                                        {trailing}
                                    </div>
                                    <div
                                        className={cn(
                                            'flex w-0 min-w-full flex-col',
                                            bottomGrows
                                                ? 'min-h-0 flex-1'
                                                : 'shrink-0',
                                        )}
                                    >
                                        {docked('bottom', true)}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                    {filled !== undefined && (
                        <div
                            key={filled.id}
                            className="flex min-h-0 min-w-0 flex-1 animate-in flex-col duration-200 ease-out fade-in-0 motion-reduce:animate-none"
                        >
                            {filled.content}
                        </div>
                    )}
                </div>
                <div className="flex shrink-0">{docked('right')}</div>
            </div>
            <div className="flex shrink-0 flex-col">{docked('bottom')}</div>
        </div>
    );
}
