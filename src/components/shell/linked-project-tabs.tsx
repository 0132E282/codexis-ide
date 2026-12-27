import { cn } from '@/lib/utils';

export function LinkedProjectTabs({
    roots,
    activeRoot,
    projectNameOf,
    onSelect,
}: {
    roots: string[];
    activeRoot: string | null;
    projectNameOf: (root: string) => string;
    onSelect: (root: string) => void;
}) {
    if (roots.length < 2) {
        return null;
    }

    return (
        <div
            data-testid="titlebar-linked-projects"
            role="tablist"
            className="ml-2 flex h-full min-w-0 shrink-0 items-center gap-1 border-l border-sidebar-border pl-2"
        >
            {roots.map((root) => (
                <button
                    key={root}
                    type="button"
                    role="tab"
                    aria-selected={root === activeRoot}
                    title={root}
                    onClick={() => onSelect(root)}
                    className={cn(
                        'max-w-40 truncate rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        root === activeRoot &&
                            'bg-accent font-medium text-foreground',
                    )}
                >
                    {projectNameOf(root)}
                </button>
            ))}
        </div>
    );
}
