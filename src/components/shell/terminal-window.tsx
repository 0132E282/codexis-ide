import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { BottomPanel } from '@/components/shell/bottom-panel';
import { ide } from '@/lib/ide';

const closeWindow = () => void getCurrentWindow().close();

const noop = () => undefined;

function BottomWindowBody({ root }: { root: string | undefined }) {
    return (
        <div className="h-screen">
            <BottomPanel
                tab="terminal"
                terminalOnly
                root={root}
                placement="bottom"
                dockedPlacement="bottom"
                onPlacementChange={noop}
                onTabChange={noop}
                onClose={closeWindow}
            />
        </div>
    );
}

export function TerminalWindow() {
    const [folder, setFolder] = useState<{ root: string | undefined } | null>(
        null,
    );

    useEffect(() => {
        void ide
            .terminalWindowRoot()
            .then((root) => setFolder({ root: root ?? undefined }))
            .catch(() => setFolder({ root: undefined }));
    }, []);

    return folder === null ? null : <BottomWindowBody root={folder.root} />;
}
