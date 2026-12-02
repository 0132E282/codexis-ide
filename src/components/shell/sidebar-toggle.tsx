import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { t } from '@/lib/i18n';

export function SidebarToggle({
    collapsed,
    onToggle,
}: {
    collapsed: boolean;
    onToggle: () => void;
}) {
    const label = collapsed
        ? t('sidebar_toggle.open_sidebar')
        : t('sidebar_toggle.collapse_sidebar');

    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onToggle}
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
        >
            {collapsed ? (
                <PanelLeftOpen
                    aria-hidden="true"
                    className="size-5 animate-in duration-150 fade-in zoom-in-95 motion-reduce:animate-none"
                />
            ) : (
                <PanelLeftClose
                    aria-hidden="true"
                    className="size-5 animate-in duration-150 fade-in zoom-in-95 motion-reduce:animate-none"
                />
            )}
        </button>
    );
}
