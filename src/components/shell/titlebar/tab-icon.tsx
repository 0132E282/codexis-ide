import { SquareTerminal, MessageSquare } from 'lucide-react';
import { FileIcon } from '@/components/ai-chat/file-icon';
import { CLI_ICONS } from '@/components/shell/chat/cli-options';
import { fileName } from '@/components/shell/titlebar/tab-labels';
import type { WorkbenchTab } from '@/lib/workbench-tabs';

export function TabIcon({ tab }: { tab: WorkbenchTab }) {
    if (tab.kind === 'file') {
        return <FileIcon name={fileName(tab.path)} className="size-4" />;
    }

    if (tab.kind === 'terminal') {
        return (
            <SquareTerminal
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
            />
        );
    }

    const Icon = tab.cli === null ? MessageSquare : CLI_ICONS[tab.cli];

    return <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
}
