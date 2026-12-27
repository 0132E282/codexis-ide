import type { ReactNode } from 'react';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { t } from '@/lib/i18n';

/** * What a file row can do from its right-click menu: copy its path (pasted into the chat it becomes a file tag) or add it to the chat. */
export type FileActions = {
    copy: (path: string) => void;
    /** * Copies just the name of the file or folder. */
    copyName: (path: string) => void;
    /** * Missing where nothing can be renamed (a GitHub repo); only files are renamed. */
    rename?: (path: string) => void;
    /** * Starts a new file or folder inside `folder` (empty: the project root); missing where nothing can be created. */
    create?: (folder: string, isFolder: boolean) => void;
    /** * Marks the file or folder to paste elsewhere; missing where nothing can be copied (a GitHub repo). */
    copyEntry?: (path: string) => void;
    /** * Pastes the marked entry into `folder` (empty: the project root). */
    paste?: (folder: string) => void;
    canPaste?: boolean;
    /** * Deletes the file or folder for good (the caller asks first); missing where nothing can be deleted (a GitHub repo). */
    remove?: (path: string, isFolder: boolean) => void;
    /** * Missing when the chat cannot take a file reference. */
    ask?: (path: string) => void;
};

/** * Folder holding `path` (empty for the project root). */
function parentFolder(path: string): string {
    return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

/** * Right-click menu of a file (or folder) row: `items` first (open, show the change...), then the shared copy / add-to-chat entries. */
export function FileContextMenu({
    path,
    actions,
    items,
    folder = false,
    copyPathLabel,
    children,
}: {
    path: string;
    actions: FileActions;
    items?: {
        label: string;
        onSelect?: () => void;
        disabled?: boolean;
        children?: {
            label: string;
            onSelect: () => void;
            disabled?: boolean;
        }[];
    }[];
    /** * A folder cannot be added to the chat as a file. */
    folder?: boolean;
    copyPathLabel?: string;
    children: ReactNode;
}) {
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
            <ContextMenuContent
                className="w-56"
                onCloseAutoFocus={(event) => {
                    // * A new-entry row takes the focus; the menu must not give it back to the row.
                    if (actions.create !== undefined) {
                        event.preventDefault();
                    }
                }}
            >
                {actions.create !== undefined && (
                    <>
                        <ContextMenuItem
                            onSelect={() =>
                                actions.create?.(
                                    folder ? path : parentFolder(path),
                                    false,
                                )
                            }
                        >
                            {t('common.new_file')}
                        </ContextMenuItem>
                        <ContextMenuItem
                            onSelect={() =>
                                actions.create?.(
                                    folder ? path : parentFolder(path),
                                    true,
                                )
                            }
                        >
                            {t('common.new_folder')}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                    </>
                )}
                {items?.map((item) =>
                    item.children !== undefined ? (
                        <ContextMenuSub key={item.label}>
                            <ContextMenuSubTrigger>
                                {item.label}
                            </ContextMenuSubTrigger>
                            <ContextMenuSubContent className="w-56">
                                {item.children.map((child) => (
                                    <ContextMenuItem
                                        key={child.label}
                                        disabled={child.disabled}
                                        onSelect={child.onSelect}
                                    >
                                        {child.label}
                                    </ContextMenuItem>
                                ))}
                            </ContextMenuSubContent>
                        </ContextMenuSub>
                    ) : (
                        <ContextMenuItem
                            key={item.label}
                            disabled={item.disabled}
                            onSelect={item.onSelect}
                        >
                            {item.label}
                        </ContextMenuItem>
                    ),
                )}
                {items !== undefined && items.length > 0 && (
                    <ContextMenuSeparator />
                )}
                {actions.copyEntry !== undefined && (
                    <ContextMenuItem onSelect={() => actions.copyEntry?.(path)}>
                        {folder
                            ? t('file_context_menu.copy_folder')
                            : t('file_context_menu.copy_file')}
                    </ContextMenuItem>
                )}
                {actions.paste !== undefined && (
                    <ContextMenuItem
                        disabled={!actions.canPaste}
                        onSelect={() =>
                            actions.paste?.(folder ? path : parentFolder(path))
                        }
                    >
                        {t('file_context_menu.paste')}
                    </ContextMenuItem>
                )}
                <ContextMenuItem onSelect={() => actions.copy(path)}>
                    {copyPathLabel ?? t('common.copy_path')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => actions.copyName(path)}>
                    {folder
                        ? t('file_context_menu.copy_name')
                        : t('common.copy_file_name')}
                </ContextMenuItem>
                {!folder && actions.rename !== undefined && (
                    <ContextMenuItem onSelect={() => actions.rename?.(path)}>
                        {t('common.rename')}
                    </ContextMenuItem>
                )}
                {!folder && (
                    <ContextMenuItem
                        disabled={actions.ask === undefined}
                        onSelect={() => actions.ask?.(path)}
                    >
                        {t('common.add_file_to_chat')}
                    </ContextMenuItem>
                )}
                {actions.remove !== undefined && (
                    <>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                            variant="destructive"
                            onSelect={() => actions.remove?.(path, folder)}
                        >
                            {t('common.delete')}
                        </ContextMenuItem>
                    </>
                )}
            </ContextMenuContent>
        </ContextMenu>
    );
}
