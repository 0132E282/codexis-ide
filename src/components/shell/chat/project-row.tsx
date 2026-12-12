import { ChevronDown, Laptop } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import Field from '@/components/form/field';
import type { AgentCli } from '@/lib/ide';
import { t } from '@/lib/i18n';

export function ProjectRow({
    busy,
    projectName,
    otherProjects,
    extraRoots,
    onExtraRootsChange,
    compact = false,
    cli,
    onModeChange,
}: {
    busy: boolean;
    projectName: string;
    otherProjects: { root: string; name: string }[];
    extraRoots: string[];
    onExtraRootsChange: (roots: string[]) => void;
    compact?: boolean;
    cli: AgentCli;
    onModeChange: (mode: string) => void;
}) {
    const [projectSearch, setProjectSearch] = useState('');
    const projectNeedle = projectSearch.trim().toLowerCase();
    const extraRootSet = new Set(extraRoots);

    return (
        <div
            className={`${compact ? '@container min-w-0 flex-1 flex-nowrap' : 'mt-1 flex-wrap'} flex items-center px-2 text-sm`}
        >
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={t('project_row.choose_working_projects')}
                        title={t('project_row.projects_the_ai_works')}
                        className={`min-w-0 max-w-full gap-1.5 text-muted-foreground ${compact ? 'shrink' : ''}`}
                    >
                        <Laptop aria-hidden="true" />
                        <span className="truncate">
                            {projectName}
                            {extraRoots.length > 0
                                ? ` +${extraRoots.length}`
                                : ''}
                        </span>
                        <ChevronDown aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align="start"
                    className="w-64"
                    onCloseAutoFocus={() => setProjectSearch('')}
                >
                    <div className="p-1">
                        <Field
                            name="project-row-search"
                            autoComplete="off"
                            value={projectSearch}
                            onChange={(event) =>
                                setProjectSearch(event.target.value)
                            }
                            onKeyDown={(event) => event.stopPropagation()}
                            aria-label={t('common.search_projects')}
                            placeholder={t('common.search_projects2')}
                        />
                    </div>
                    <DropdownMenuCheckboxItem checked disabled>
                        {projectName}
                    </DropdownMenuCheckboxItem>
                    {otherProjects.length === 0 && (
                        <DropdownMenuItem disabled>
                            {t('project_row.no_other_projects_yet')}
                        </DropdownMenuItem>
                    )}
                    {otherProjects
                        .filter((other) =>
                            other.name.toLowerCase().includes(projectNeedle),
                        )
                        .map((other) => (
                            <DropdownMenuCheckboxItem
                                key={other.root}
                                checked={extraRootSet.has(other.root)}
                                onSelect={(event) => event.preventDefault()}
                                onCheckedChange={(on) => {
                                    onExtraRootsChange(
                                        on
                                            ? [...extraRoots, other.root]
                                            : extraRoots.filter(
                                                  (root) => root !== other.root,
                                              ),
                                    );

                                    if (on && cli === 'claude') {
                                        onModeChange('bypassPermissions');
                                    }
                                }}
                            >
                                {other.name}
                            </DropdownMenuCheckboxItem>
                        ))}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
