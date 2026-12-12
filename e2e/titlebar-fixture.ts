import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

// * The titlebar strip: chat, terminal and file tabs of the open project, the "+" menu, the right pane, and tabs dragged into the split. The backend is stubbed; its events (terminal output, the agent's file edits) are sent through the stub's own listener table.
export const EVIDENCE = '.agents/storage/titlebar-tabs';

export declare global {
    interface Window {
        __emit: (event: string, payload: unknown) => void;
        __calls: { command: string; args: Record<string, unknown> }[];
    }
}

/** `hasBeta`: a second project, Beta, with one chat (21), for a split across projects. */
export async function openApp(page: Page, width = 1600, hasBeta = false) {
    await page.addInitScript((withBeta: boolean) => {
        localStorage.setItem('codexis.onboarding.completed', 'true');
        localStorage.setItem('codexis.language', 'vi');

        const alpha = '/fixture/alpha';
        const beta = '/fixture/beta';
        const betaConversations = [{ id: 21, title: 'Beta latest' }];
        const conversations = [1, 2, 3].map((id) => ({
            id,
            title: `Chat ${id}`,
        }));
        const callbacks = new Map<number, (message: unknown) => void>();
        const listeners = new Map<string, number[]>();
        let callbackId = 0;

        window.__calls = [];
        window.__emit = (event, payload) =>
            (listeners.get(event) ?? []).forEach((handler) =>
                callbacks.get(handler)?.({ event, id: handler, payload }),
            );
        window.__TAURI_INTERNALS__ = {
            metadata: {
                currentWindow: { label: 'main' },
                currentWebview: { label: 'main' },
            },
            transformCallback: (callback: (message: unknown) => void) => {
                callbackId += 1;
                callbacks.set(callbackId, callback);

                return callbackId;
            },
            unregisterCallback: () => undefined,
            convertFileSrc: (path: string) => path,
            invoke: async (
                command: string,
                args: Record<string, unknown> = {},
            ) => {
                window.__calls.push({ command, args });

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
                        return {
                            language: 'vi',
                            appearance: 'dark',
                            terminalFontSize: 12,
                        };
                    case 'workspace_info':
                        return { name: 'alpha', root: alpha };
                    case 'projects_list':
                        return {
                            projects: [
                                {
                                    id: 'alpha',
                                    name: 'Alpha',
                                    folders: [alpha],
                                    env: [],
                                },
                                ...(withBeta
                                    ? [
                                          {
                                              id: 'beta',
                                              name: 'Beta',
                                              folders: [beta],
                                              env: [],
                                          },
                                      ]
                                    : []),
                            ],
                            selected: 'alpha',
                        };
                    case 'projects_select':
                        return { name: 'alpha', root: alpha };
                    case 'chat_list':
                        return (
                            args.root === beta
                                ? betaConversations
                                : conversations
                        ).map((conversation) => ({
                            ...conversation,
                            updatedAt: 1_700_000_000,
                            turns: 1,
                        }));
                    case 'chat_load':
                        return {
                            workspace: args.root ?? alpha,
                            conversation: args.conversation ?? 1,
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
                            title:
                                betaConversations.find(
                                    (chat) => chat.id === pick.conversation,
                                )?.title ?? `Chat ${pick.conversation}`,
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
                        return {
                            paths: [
                                'README.md',
                                'src/app.ts',
                                'src/lib/util.ts',
                            ],
                            truncated: false,
                        };
                    case 'local_changes':
                        return {
                            git: true,
                            files: [
                                {
                                    path: 'src/app.ts',
                                    status: 'M',
                                    added: 33,
                                    removed: 2,
                                },
                            ],
                        };
                    case 'local_branches':
                        return {
                            git: true,
                            current: 'main',
                            branches: ['main'],
                            worktrees: [],
                        };
                    case 'workspace_list_directory':
                        return String(args.path) === 'src'
                            ? ['src/app.ts', 'src/lib/']
                            : ['src/lib/util.ts'];
                    case 'background_list':
                        return { tasks: [] };
                    case 'workspace_read':
                        return { content: 'export {};\n', hash: 'x' };
                    case 'agent_models':
                    case 'git_log':
                    case 'git_outgoing':
                    case 'plan_records_list':
                        return [];
                    case 'plan_docs_list':
                        return {
                            root: alpha,
                            plans: [],
                            skipped: 0,
                            truncated: false,
                        };
                        return [];
                    case 'plugin:event|listen': {
                        const event = String(args.event);

                        listeners.set(event, [
                            ...(listeners.get(event) ?? []),
                            Number(args.handler),
                        ]);

                        return Number(args.handler);
                    }
                    default:
                        return null;
                }
            },
        };
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    }, hasBeta);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
}

export const strip = (page: Page) =>
    page.getByRole('tablist', { name: 'Thẻ đang mở' });

export const stripTab = (page: Page, name: string | RegExp) =>
    strip(page).getByRole('tab', { name, exact: true });

export const tabNames = (page: Page) =>
    strip(page)
        .getByRole('tab')
        .evaluateAll((tabs) =>
            tabs.map((tab) => tab.getAttribute('aria-label')),
        );

export const sidebarChat = (page: Page, title: string) =>
    page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: title, exact: true });

export const commandCalls = (page: Page, command: string) =>
    page.evaluate(
        (name) =>
            window.__calls
                .filter((call) => call.command === name)
                .map((call) => call.args),
        command,
    );

export async function openChat(page: Page, title: string) {
    await sidebarChat(page, title).click();
    await expect(sidebarChat(page, title)).toHaveAttribute(
        'aria-current',
        'true',
    );
}

export async function openPlusMenu(page: Page) {
    await page.getByTestId('titlebar-new-tab').click();
    await expect(page.getByRole('menu')).toBeVisible();
}

export async function newTerminal(page: Page) {
    await openPlusMenu(page);
    await page.getByRole('menuitem', { name: /^Terminal/ }).click();
}

/** Presses `source`, moves over a point of `target` (shares of its size) and lets go. */
export async function dragTo(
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
        { steps: 10 },
    );
    await page.mouse.up();

    if (alt) {
        await page.keyboard.up('Alt');
    }
}

export const shot = (page: Page, project: string, name: string) =>
    page.screenshot({ path: `${EVIDENCE}/${project}-${name}.png` });

/** Conversation (or pane id) → tile of every pane of the split, shown or not. */
export const layoutOf = (page: Page) =>
    page
        .getByTestId('chat-split-pane')
        .evaluateAll((panes) =>
            Object.fromEntries(
                panes.map((pane) => [
                    pane.getAttribute('data-conversation'),
                    pane.getAttribute('data-tile'),
                ]),
            ),
        );

/** Picks one item of the "+" menu's "Mở ở khung phải" section. */
export async function pickPanel(page: Page, id: string) {
    await openPlusMenu(page);
    await page.getByTestId(`titlebar-panel-${id}`).click();
    await expect(page.getByRole('menu')).toBeHidden();
}

export const RIGHT_PANE_CHOICES: [string, RegExp][] = [
    ['plans', /Kế hoạch/],
    ['background', /Việc chạy nền/],
    ['history', /Lịch sử/],
    ['pull_requests', /Pull Requests/],
    ['data', /Dữ liệu/],
];
