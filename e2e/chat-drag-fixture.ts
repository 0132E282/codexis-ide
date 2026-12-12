import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

// * Dragging chats and projects onto the main area tiles the screen as macOS does; the backend is stubbed and keeps the saved split in localStorage, so a reload reads it back.
export const EVIDENCE = '.agents/storage/drag-split';

export async function openApp(page: Page) {
    await page.addInitScript(() => {
        localStorage.setItem('codexis.onboarding.completed', 'true');
        localStorage.setItem('codexis.language', 'vi');

        const alpha = '/fixture/alpha';
        const beta = '/fixture/beta';
        const conversations: Record<string, { id: number; title: string }[]> = {
            [alpha]: [1, 2, 3, 4, 5].map((id) => ({
                id,
                title: `Chat ${id}`,
            })),
            [beta]: [{ id: 21, title: 'Beta latest' }],
        };
        const titleOf = (id: number) =>
            Object.values(conversations)
                .flat()
                .find((conversation) => conversation.id === id)?.title ?? '';
        let callbackId = 0;
        let activeRoot = alpha;
        const calls: { command: string; args: Record<string, unknown> }[] = [];

        Object.assign(window, { __calls: calls });

        window.__TAURI_INTERNALS__ = {
            metadata: {
                currentWindow: { label: 'main' },
                currentWebview: { label: 'main' },
            },
            transformCallback: () => ++callbackId,
            unregisterCallback: () => undefined,
            convertFileSrc: (path: string) => path,
            invoke: async (
                command: string,
                args: Record<string, unknown> = {},
            ) => {
                calls.push({ command, args });

                switch (command) {
                    case 'auth_status':
                        return [
                            {
                                provider: 'claude',
                                installed: true,
                                loggedIn: true,
                                account: null,
                                details: [],
                            },
                        ];
                    case 'settings_get':
                        return { language: 'vi', appearance: 'dark' };
                    case 'workspace_info':
                        return { name: 'alpha', root: activeRoot };
                    case 'projects_list':
                        return {
                            projects: [
                                {
                                    id: 'alpha',
                                    name: 'Alpha',
                                    folders: [alpha],
                                    env: [],
                                },
                                {
                                    id: 'beta',
                                    name: 'Beta',
                                    folders: [beta],
                                    env: [],
                                },
                            ],
                            selected: 'alpha',
                        };
                    case 'projects_select':
                        activeRoot = args.id === 'beta' ? beta : alpha;

                        return { name: String(args.id), root: activeRoot };
                    case 'chat_list':
                        return (
                            conversations[String(args.root ?? activeRoot)] ?? []
                        ).map((conversation) => ({
                            ...conversation,
                            updatedAt: 0,
                            turns: 1,
                        }));
                    case 'chat_load':
                        return {
                            workspace: args.root ?? activeRoot,
                            conversation: args.conversation ?? 99,
                            turns: [],
                            sessions: {},
                        };
                    case 'chat_new':
                        return 77;
                    case 'chat_grid_get':
                        return (
                            JSON.parse(
                                localStorage.getItem('codexis.test-grid') ??
                                    '[]',
                            ) as {
                                root: string;
                                conversation: number;
                                tile: unknown;
                            }[]
                        ).map((pick) => ({
                            workspace: pick.root,
                            conversation: pick.conversation,
                            title: titleOf(pick.conversation),
                            tile: pick.tile,
                        }));
                    case 'chat_grid_save':
                        localStorage.setItem(
                            'codexis.test-grid',
                            JSON.stringify(args.picks),
                        );

                        return null;
                    case 'window_is_fullscreen':
                        return false;
                    case 'workspace_tree':
                        return { paths: ['README.md'], truncated: false };
                    case 'local_changes':
                        return { git: true, files: [] };
                    case 'local_branches':
                        return {
                            git: true,
                            current: 'main',
                            branches: ['main'],
                            worktrees: [],
                        };
                    case 'workspace_read':
                        return { content: 'export {};\n', hash: 'x' };
                    case 'agent_models':
                    case 'git_log':
                        return [];
                    case 'plugin:event|listen':
                        return 1;
                    default:
                        return null;
                }
            },
        };
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/');
}

export const sidebarChat = (page: Page, title: string) =>
    page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: title, exact: true });

export const splitPanes = (page: Page) => page.getByTestId('chat-split-pane');

export const paneOf = (page: Page, conversation: number) =>
    page.locator(
        `[data-testid="chat-split-pane"][data-conversation="${conversation}"]`,
    );

/** Conversation → tile ("column,row,columnSpan,rowSpan") of every pane on screen. */
export async function layoutOf(page: Page) {
    const panes = await splitPanes(page).evaluateAll((elements) =>
        elements.map((element) => [
            Number(element.getAttribute('data-conversation')),
            element.getAttribute('data-tile'),
        ]),
    );

    return Object.fromEntries(panes);
}

/**
 * Presses `source` and moves the pointer over a point of `target` (shares of its width and height), with Option/Alt held when asked: real mouse input, the same in Chromium and WebKit.
 */
export async function dragOver(
    page: Page,
    source: Locator,
    target: Locator,
    x: number,
    y: number,
    alt = false,
) {
    const from = await source.boundingBox();
    const bounds = await target.boundingBox();

    if (from === null || bounds === null) {
        throw new Error('drag source or drop target is not on screen');
    }

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();

    if (alt) {
        await page.keyboard.down('Alt');
    }

    await page.mouse.move(
        bounds.x + bounds.width * x,
        bounds.y + bounds.height * y,
        { steps: 8 },
    );

    return alt;
}

/** Lets go of the drag held by `dragOver`. */
export async function drop(page: Page, alt: boolean) {
    await page.mouse.up();

    if (alt) {
        await page.keyboard.up('Alt');
    }
}

export async function dragAndDrop(
    page: Page,
    source: Locator,
    target: Locator,
    x: number,
    y: number,
    alt = false,
) {
    await drop(page, await dragOver(page, source, target, x, y, alt));
}

/** A screenshot once the preview has finished moving to its tile (150 ms). */
export async function evidence(page: Page, project: string, name: string) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${EVIDENCE}/${project}-${name}.png` });
}

export const previewLabel = (page: Page) =>
    page.getByTestId('split-drop-label');

/** Opens a chat on its own and waits until the app knows it is the one shown (the pane a drop starts from). */
export async function openChat(page: Page, title: string) {
    await sidebarChat(page, title).click();
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
    await expect(sidebarChat(page, title)).toHaveAttribute(
        'aria-current',
        'true',
    );
}

export const openChatOne = (page: Page) => openChat(page, 'Chat 1');
