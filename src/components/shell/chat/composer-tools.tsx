import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lib/i18n';

export function ComposerTools({
    busy,
    onAddFiles,
}: {
    busy: boolean;
    onAddFiles: () => void;
}) {
    return (
        <>
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={busy}
                aria-label={t('composer_tools.add_file')}
                title={t('composer_tools.add_afile_to')}
                onClick={onAddFiles}
                className="hidden text-muted-foreground @xl:inline-flex"
            >
                <Plus aria-hidden="true" />
            </Button>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy}
                        aria-label={t('common.add')}
                        className="text-muted-foreground @xl:hidden"
                    >
                        <Plus aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem disabled={busy} onSelect={onAddFiles}>
                        <Plus aria-hidden="true" />
                        {t('composer_tools.add_file')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
}
