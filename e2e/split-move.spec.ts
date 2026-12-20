import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// * The titlebar strip: chat, terminal and file tabs of the open project, the "+" menu, the right pane, and tabs dragged into the split. The backend is stubbed; its events (terminal output, the agent's file edits) are sent through the stub's own listener table.

declare global {
    interface Window {
        __emit: (event: string, payload: unknown) => void;
        __calls: { command: string; args: Record<string, unknown> }[];
    }
}

/** `hasBeta`: a second project, Beta, with one chat (21), for a split across projects. */
async function openApp(page: Page, width = 1600, hasBeta = false) {
    await page.addInitScript((withBeta: boolean) => {
        localStorage.setItem('codexis.onboarding.completed', 'true');
        localStorage.setItem('codexis.language', 'vi');

        const alpha = '/fixture/alpha';
        const beta = '/fixture/beta';
        const betaConversations = [{ id: 21, title: 'Beta latest' }];
        const conversations = [1, 2, 3, 4].map((id) => ({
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
                        if (
                            localStorage.getItem('fixture-slow-settings') ===
                            'true'
                        )
                            return new Promise(() => undefined);
                        return {
                            language: 'vi',
                            appearance: 'dark',
                            terminalFontSize: 12,
                            defaultCli:
                                localStorage.getItem('fixture-default-cli') ??
                                '',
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
                    case 'plugin:dialog|open':
                        return ['/fixture/destination'];
                    case 'projects_github_repositories':
                        if (
                            localStorage.getItem('github-signed-out') === 'true'
                        )
                            throw 'projects.github_signed_out';
                        return [
                            { fullName: 'alpha/public', isPrivate: false },
                            { fullName: 'team/private', isPrivate: true },
                        ];
                    case 'projects_clone_github_repository':
                        return '/fixture/destination/private';
                    case 'projects_clone_repository':
                        if (args.url === 'https://example.com/fail.git')
                            throw 'projects.clone_failed';
                        return '/fixture/destination/example';
                    case 'projects_add':
                        return {
                            id: 'example',
                            name: 'Example',
                            folders: ['/fixture/destination/example'],
                            env: [],
                        };
                    case 'projects_select':
                        return args.id === 'beta'
                            ? { name: 'beta', root: beta }
                            : { name: 'alpha', root: alpha };
                    case 'chat_list':
                        if (
                            args.root === beta &&
                            localStorage.getItem('fixture-beta-list-fails') ===
                                'true'
                        )
                            throw 'fixture.list_failed';
                        return (
                            args.root === beta
                                ? localStorage.getItem('fixture-empty-beta') ===
                                  'true'
                                    ? []
                                    : betaConversations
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
                            turns:
                                args.root === beta &&
                                localStorage.getItem('fixture-beta-codex') ===
                                    'true'
                                    ? [
                                          {
                                              id: 'turn-1',
                                              cli: 'codex',
                                              prompt: 'Hello',
                                              answer: 'Done',
                                              error: null,
                                          },
                                      ]
                                    : [],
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

const strip = (page: Page) =>
    page.getByRole('tablist', { name: 'Thẻ đang mở' });
const stripTab = (page: Page, name: string | RegExp) =>
    strip(page).getByRole('tab', { name, exact: true });
const sidebarChat = (page: Page, title: string) =>
    page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: title, exact: true });
const commandCalls = (page: Page, command: string) =>
    page.evaluate(
        (name) =>
            window.__calls
                .filter((call) => call.command === name)
                .map((call) => call.args),
        command,
    );

async function openChat(page: Page, title: string) {
    await sidebarChat(page, title).click();
    await expect(sidebarChat(page, title)).toHaveAttribute(
        'aria-current',
        'true',
    );
}

async function openPlusMenu(page: Page) {
    await page.getByTestId('titlebar-new-tab').click();
    await expect(page.getByRole('menu')).toBeVisible();
}

async function newTerminal(page: Page) {
    await openPlusMenu(page);
    await page.getByRole('menuitem', { name: /^Terminal/ }).click();
}

/** Presses `source`, moves over a point of `target` (shares of its size) and lets go. */
async function dragTo(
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

test('dragging a chat pane to empty titlebar separates it and preserves the remaining chat', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await dragTo(
        page,
        page.locator(
            '[data-conversation="2"] [data-testid="chat-split-pane-header"]',
        ),
        page.getByTestId('titlebar-drop-space'),
        0.5,
        0.5,
    );
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 1"]'),
    ).toHaveCount(1);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(1);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('moving a pane to another group dissolves the source and keeps its other chat', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await newTerminal(page);
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toBeVisible();
    await dragTo(
        page,
        stripTab(page, 'Terminal 2'),
        stripTab(page, 'Terminal 1'),
        0.5,
        0.5,
    );
    const groups = page.getByTestId('titlebar-group-tab');
    await expect(groups).toHaveCount(2);
    const source = groups.filter({ hasText: 'Alpha ×2' }).first();
    await source.click();
    await expect(
        page.locator(
            '[data-conversation="2"] [data-testid="chat-split-pane-header"]',
        ),
    ).toBeVisible();
    const target = groups.filter({ hasText: 'Terminal' });
    await dragTo(
        page,
        page.locator(
            '[data-conversation="2"] [data-testid="chat-split-pane-header"]',
        ),
        target,
        0.5,
        0.5,
    );
    await expect(groups).toHaveCount(1);
    await expect(groups.first()).toHaveAttribute('data-count', '3');
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 1"]'),
    ).toHaveCount(1);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('a pane from another project becomes a visible standalone tab', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        page
            .locator('aside[aria-label="Thanh bên"]')
            .getByRole('button', { name: /^Beta/ }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const betaPane = page.locator(
        '[data-testid="chat-split-pane"][data-conversation="21"]',
    );
    await expect(betaPane).toBeVisible();
    await dragTo(
        page,
        betaPane.getByTestId('chat-split-pane-header'),
        page.getByTestId('titlebar-drop-space'),
        0.5,
        0.5,
    );
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Beta latest"]'),
    ).toBeVisible();
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('dropping a pane onto an existing standalone tab detaches it without replacing the tab', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await newTerminal(page);
    const terminal = stripTab(page, 'Terminal 1');
    await expect(terminal).toBeVisible();
    await page.getByTestId('titlebar-group-tab').click();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await dragTo(
        page,
        page.locator(
            '[data-conversation="2"] [data-testid="chat-split-pane-header"]',
        ),
        terminal,
        0.5,
        0.5,
    );
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(terminal).toBeVisible();
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveAttribute('aria-selected', 'true');
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('clicking a grouped sidebar chat from a standalone tab opens its group', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await newTerminal(page);
    await expect(stripTab(page, 'Terminal 1')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await sidebarChat(page, 'Chat 2').click();
    await expect(page.getByTestId('chat-split')).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await expect(sidebarChat(page, 'Chat 2')).toHaveAttribute(
        'aria-current',
        'true',
    );
    await expect(page.getByTestId('titlebar-group-tab')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('clicking a chat in another group activates its group without changing either group', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await newTerminal(page);
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toBeVisible();
    await dragTo(
        page,
        stripTab(page, 'Terminal 2'),
        stripTab(page, 'Terminal 1'),
        0.5,
        0.5,
    );
    const groups = page.getByTestId('titlebar-group-tab');
    await expect(groups).toHaveCount(2);
    await expect(groups.filter({ hasText: 'Terminal' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await sidebarChat(page, 'Chat 2').click();
    await expect(groups).toHaveCount(2);
    await expect(
        groups.filter({ hasText: 'Alpha ×2' }).first(),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await expect(sidebarChat(page, 'Chat 2')).toHaveAttribute(
        'aria-current',
        'true',
    );
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('sidebar picks an existing group pane while ungrouped chats keep their prior behavior', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await sidebarChat(page, 'Chat 1').click();
    await expect(sidebarChat(page, 'Chat 1')).toHaveAttribute(
        'aria-current',
        'true',
    );
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await sidebarChat(page, 'Chat 3').click();
    await expect(page.getByTestId('chat-split')).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="3"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toHaveCount(0);
    await newTerminal(page);
    await sidebarChat(page, 'Chat 1').click();
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
    await expect(sidebarChat(page, 'Chat 1')).toHaveAttribute(
        'aria-current',
        'true',
    );
    await expect(page.getByTestId('titlebar-group-tab')).toHaveAttribute(
        'data-count',
        '2',
    );
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('dropping a standalone chat tab onto an existing terminal group keeps all panes', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toBeVisible();
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Terminal 2'),
        0.5,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    const pane = page.getByTestId('chat-split-pane').first();
    await dragTo(page, stripTab(page, 'Alpha – Claude'), pane, 0.5, 0.5);
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(3);
    await expect(page.getByTestId('terminal-tab-view')).toHaveCount(2);
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    await expect(page.getByTestId('titlebar-group-tab')).toHaveAttribute(
        'data-count',
        '3',
    );
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('adding to a terminal group by its nav tab preserves panes and a full group refuses another chat', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toBeVisible();
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Terminal 2'),
        0.5,
        0.5,
    );
    const group = page.getByTestId('titlebar-group-tab');
    await expect(group).toHaveAttribute('data-count', '2');
    await dragTo(page, stripTab(page, 'Alpha – Claude'), group, 0.5, 0.5);
    await expect(group).toHaveAttribute('data-count', '3');
    await dragTo(page, sidebarChat(page, 'Chat 2'), group, 0.5, 0.5);
    await expect(group).toHaveAttribute('data-count', '4');
    const before = await page
        .getByTestId('chat-split-pane')
        .evaluateAll((panes) =>
            panes.map((pane) => pane.getAttribute('data-conversation')).sort(),
        );
    await dragTo(
        page,
        sidebarChat(page, 'Chat 3'),
        page.getByTestId('chat-split-pane').first(),
        0.5,
        0.5,
    );
    await expect(
        page.getByText('Màn hình chia có tối đa 4 khung chat'),
    ).toBeVisible();
    await expect
        .poll(() =>
            page
                .getByTestId('chat-split-pane')
                .evaluateAll((panes) =>
                    panes
                        .map((pane) => pane.getAttribute('data-conversation'))
                        .sort(),
                ),
        )
        .toEqual(before);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('dropping a chat onto a single terminal adds a pane without closing it', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await expect(stripTab(page, 'Terminal 1')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await dragTo(
        page,
        stripTab(page, 'Alpha – Claude'),
        page.getByTestId('single-chat-drop-area'),
        0.5,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await expect(page.getByTestId('terminal-tab-view')).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('creating two chat groups and a terminal group keeps them independent', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const groups = page.getByTestId('titlebar-group-tab');
    await expect(groups).toHaveCount(1);
    await newTerminal(page);
    await openChat(page, 'Chat 3');
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
    await dragTo(
        page,
        sidebarChat(page, 'Chat 4'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(groups).toHaveCount(2);
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="3"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="4"]'),
    ).toBeVisible();
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toBeVisible();
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Terminal 2'),
        0.5,
        0.5,
    );
    await expect(groups).toHaveCount(3);
    await expect(page.getByTestId('terminal-tab-view')).toHaveCount(2);
    await groups.nth(0).click();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await groups.nth(1).click();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="3"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="4"]'),
    ).toBeVisible();
    await groups.nth(2).click();
    await expect(page.getByTestId('terminal-tab-view')).toHaveCount(2);
    await expect(groups).toHaveCount(3);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
    await page.reload();
    await expect(groups).toHaveCount(3);
    await sidebarChat(page, 'Chat 1').click();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
    await sidebarChat(page, 'Chat 3').click();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="3"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="4"]'),
    ).toBeVisible();
    await groups.filter({ hasText: 'Terminal' }).click();
    await expect(page.getByTestId('terminal-tab-view')).toHaveCount(2);
});

test('opening a sidebar session in a split from a standalone chat creates another group', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const groups = page.getByTestId('titlebar-group-tab');
    await expect(groups).toHaveCount(1);
    await newTerminal(page);
    await openChat(page, 'Chat 3');
    const row = page.locator('aside[aria-label="Thanh bên"] li').filter({
        has: page.getByRole('button', { name: 'Chat 4', exact: true }),
    });
    await row.hover();
    await row.getByRole('button', { name: 'Thao tác khác' }).click();
    await page
        .getByRole('menuitem', { name: 'Mở trong màn hình chia' })
        .click();
    await expect(groups).toHaveCount(2);
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="3"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="4"]'),
    ).toBeVisible();
    await sidebarChat(page, 'Chat 1').click();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
});

test('closing a chat pane closes its tab and keeps its history and remaining pane', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await page
        .locator('[data-testid="chat-split-pane"][data-conversation="2"]')
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 1"]'),
    ).toHaveCount(1);
    await expect(sidebarChat(page, 'Chat 2')).toBeVisible();
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('closing a mixed group can be cancelled, then closes its tabs and shell but keeps chat history', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(1);
    await dragTo(
        page,
        stripTab(page, 'Alpha – Claude'),
        stripTab(page, 'Terminal 1'),
        0.5,
        0.5,
    );
    const group = page.getByTestId('titlebar-group-tab');
    await expect(group).toHaveAttribute('data-count', '2');
    await group
        .getByRole('button', { name: /Bỏ chia màn hình|Đóng nhóm/ })
        .click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button').first().click();
    await expect(group).toBeVisible();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
    await group
        .getByRole('button', { name: /Bỏ chia màn hình|Đóng nhóm/ })
        .click();
    await dialog.getByRole('button').last().click();
    await expect(group).toHaveCount(0);
    await expect(stripTab(page, 'Terminal 1')).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 1"]'),
    ).toHaveCount(0);
    await expect(sidebarChat(page, 'Chat 1')).toBeVisible();
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_close')).length)
        .toBe(1);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('closing an inactive chat group keeps the active group and chat history', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await newTerminal(page);
    await openChat(page, 'Chat 3');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 4'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const groups = page.getByTestId('titlebar-group-tab');
    await expect(groups).toHaveCount(2);
    await groups.nth(0).getByRole('button', { name: 'Đóng nhóm' }).click();
    await expect(groups).toHaveCount(1);
    await expect(groups.first()).toHaveAttribute('aria-selected', 'true');
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="3"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="4"]'),
    ).toBeVisible();
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 1"]'),
    ).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(0);
    await expect(sidebarChat(page, 'Chat 1')).toBeVisible();
    await expect(sidebarChat(page, 'Chat 2')).toBeVisible();
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('cancelling terminal pane closure keeps its shell and group', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await dragTo(
        page,
        stripTab(page, 'Alpha – Claude'),
        stripTab(page, 'Terminal 1'),
        0.5,
        0.5,
    );
    const terminalPane = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('terminal-tab-view') });
    await terminalPane
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button').first().click();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await expect(terminalPane).toBeVisible();
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
    await terminalPane
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await dialog.getByRole('button').last().click();
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(stripTab(page, 'Terminal 1')).toHaveCount(0);
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_close')).length)
        .toBe(1);
    await expect(sidebarChat(page, 'Chat 1')).toBeVisible();
});

test('closing the only chat group closes both tabs without deleting history', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page
        .getByTestId('titlebar-group-tab')
        .getByRole('button', { name: 'Đóng nhóm' })
        .click();
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 1"]'),
    ).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(0);
    await expect(sidebarChat(page, 'Chat 1')).toBeVisible();
    await expect(sidebarChat(page, 'Chat 2')).toBeVisible();
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('closing a group or pane containing a file is blocked to protect drafts', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('sửa app.ts');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate(
        (run) =>
            window.__emit('agent-event', {
                runId: run,
                kind: 'tool',
                text: JSON.stringify({
                    id: 'edit-1',
                    name: 'Edit',
                    description: '',
                    input: '/fixture/alpha/src/app.ts',
                    before: 'a',
                    after: 'b',
                }),
            }),
        runId,
    );
    const fileTab = stripTab(page, 'app.ts');
    await expect(fileTab).toBeVisible();
    await dragTo(
        page,
        fileTab,
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const group = page.getByTestId('titlebar-group-tab');
    const filePane = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('file-tab-view') });
    await expect(filePane).toBeVisible();
    await group.getByRole('button', { name: 'Đóng nhóm' }).click();
    await expect(
        page.getByText('Không thể đóng khi nhóm chứa tệp.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await filePane
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('Git view hides project conversations and switching back restores them', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    await expect(sidebarChat(page, 'Chat 1')).toBeVisible();
    await page.getByRole('button', { name: 'Lịch sử và nhánh Git' }).click();
    await expect(sidebarChat(page, 'Chat 1')).toHaveCount(0);
    await expect(
        sidebar.getByRole('button', { name: 'Cuộc trò chuyện mới' }),
    ).toHaveCount(0);
    await expect(
        sidebar.getByRole('button', { name: 'Alpha', exact: true }),
    ).toBeVisible();
    await sidebar.getByRole('button', { name: 'Beta', exact: true }).click();
    await expect(
        sidebar.getByRole('button', { name: 'Beta', exact: true }),
    ).toHaveAttribute('aria-current', 'true');
    await expect(sidebarChat(page, 'Beta latest')).toHaveCount(0);
    await page.getByRole('button', { name: 'Trang chủ' }).click();
    await expect(sidebarChat(page, 'Beta latest')).toBeVisible();
    await expect(
        sidebar.getByRole('button', { name: 'Cuộc trò chuyện mới' }),
    ).toBeVisible();
    await sidebar.getByRole('button', { name: /^Alpha/ }).click();
    await expect(sidebarChat(page, 'Chat 1')).toBeVisible();
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('clones a Git URL into the chosen folder only after confirmation and adds the project', async ({
    page,
}) => {
    await openApp(page);
    const dialog = page.getByRole('dialog');
    await expect
        .poll(async () => {
            if ((await dialog.count()) === 0)
                await page
                    .getByRole('button', { name: 'Thêm mới dự án' })
                    .click();
            return dialog.count();
        })
        .toBe(1);
    await expect(dialog.getByRole('tab')).toHaveText(['Local', 'Git']);
    await expect(dialog.getByLabel('Tên', { exact: true })).toBeVisible();
    await dialog.getByRole('tab', { name: 'Git', exact: true }).click();
    await dialog.getByRole('tab', { name: 'URL', exact: true }).click();
    await dialog
        .getByLabel('URL kho Git')
        .fill('https://example.com/example.git');
    await dialog.getByLabel('Tên', { exact: true }).fill('Example');
    await dialog.getByLabel('Tên thư mục mới').fill('example');
    await dialog.getByRole('button', { name: 'Chọn thư mục chứa' }).click();
    await expect(dialog.getByLabel('Đường dẫn local')).toHaveValue(
        '/fixture/destination',
    );
    expect(await commandCalls(page, 'projects_clone_repository')).toHaveLength(
        0,
    );
    await dialog.getByRole('button', { name: 'Sao chép', exact: true }).click();
    await expect
        .poll(async () => (await commandCalls(page, 'projects_add')).length)
        .toBe(1);
    expect(await commandCalls(page, 'projects_clone_repository')).toEqual([
        {
            url: 'https://example.com/example.git',
            parent: '/fixture/destination',
            folder: 'example',
        },
    ]);
    expect(await commandCalls(page, 'projects_add')).toEqual([
        {
            project: {
                name: 'Example',
                folders: ['/fixture/destination/example'],
                env: [],
            },
        },
    ]);
    await expect(dialog).toHaveCount(0);
});

test('a failed clone reports the error and does not add a project', async ({
    page,
}) => {
    await openApp(page);
    const dialog = page.getByRole('dialog');
    await expect
        .poll(async () => {
            if ((await dialog.count()) === 0)
                await page
                    .getByRole('button', { name: 'Thêm mới dự án' })
                    .click();
            return dialog.count();
        })
        .toBe(1);
    await dialog.getByRole('tab', { name: 'Git', exact: true }).click();
    await dialog.getByRole('tab', { name: 'URL', exact: true }).click();
    await dialog.getByLabel('URL kho Git').fill('https://example.com/fail.git');
    await dialog.getByLabel('Tên', { exact: true }).fill('Example');
    await dialog.getByLabel('Tên thư mục mới').fill('example');
    await dialog.getByRole('button', { name: 'Chọn thư mục chứa' }).click();
    await expect(dialog.getByLabel('Đường dẫn local')).toHaveValue(
        '/fixture/destination',
    );
    await dialog.getByRole('button', { name: 'Sao chép', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(
        'Không thể sao chép kho Git',
    );
    expect(await commandCalls(page, 'projects_add')).toHaveLength(0);
});

test('new environment keeps Local project creation available', async ({
    page,
}) => {
    await openApp(page);
    const dialog = page.getByRole('dialog');
    await expect
        .poll(async () => {
            if ((await dialog.count()) === 0)
                await page
                    .getByRole('button', { name: 'Thêm mới dự án' })
                    .click();
            return dialog.count();
        })
        .toBe(1);
    await expect(dialog.getByRole('tab', { name: 'Local' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await dialog.getByLabel('Tên', { exact: true }).fill('Local example');
    await dialog.getByRole('button', { name: 'Tạo', exact: true }).click();
    await expect
        .poll(async () => (await commandCalls(page, 'projects_add')).length)
        .toBe(1);
    expect(await commandCalls(page, 'projects_add')).toEqual([
        { project: { name: 'Local example', folders: [], env: [] } },
    ]);
});

test('GitHub repository picker filters, refreshes, and clones a selected private repository', async ({
    page,
}) => {
    await openApp(page);
    const dialog = page.getByRole('dialog');
    await expect
        .poll(async () => {
            if ((await dialog.count()) === 0)
                await page
                    .getByRole('button', { name: 'Thêm mới dự án' })
                    .click();
            return dialog.count();
        })
        .toBe(1);
    await dialog.getByRole('tab', { name: 'Git', exact: true }).click();
    await expect(
        dialog.getByRole('button', { name: /team\/private/ }),
    ).toBeVisible();
    await dialog.getByLabel('Lọc repository').fill('private');
    await expect(
        dialog.getByRole('button', { name: /alpha\/public/ }),
    ).toHaveCount(0);
    await dialog.getByRole('button', { name: /team\/private/ }).click();
    await expect(dialog.getByLabel('Tên thư mục mới')).toHaveValue('private');
    const previousLoads = (
        await commandCalls(page, 'projects_github_repositories')
    ).length;
    await dialog.getByRole('button', { name: 'Làm mới repository' }).click();
    await expect
        .poll(
            async () =>
                (await commandCalls(page, 'projects_github_repositories'))
                    .length,
        )
        .toBeGreaterThan(previousLoads);
    await expect(
        dialog.getByRole('button', { name: /team\/private/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Chọn thư mục chứa' }).click();
    await expect(dialog.getByLabel('Đường dẫn local')).toHaveValue(
        '/fixture/destination',
    );
    expect(
        await commandCalls(page, 'projects_clone_github_repository'),
    ).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Sao chép', exact: true }).click();
    await expect
        .poll(async () => (await commandCalls(page, 'projects_add')).length)
        .toBe(1);
    expect(
        await commandCalls(page, 'projects_clone_github_repository'),
    ).toEqual([
        {
            fullName: 'team/private',
            parent: '/fixture/destination',
            folder: 'private',
        },
    ]);
    expect((await commandCalls(page, 'projects_add'))[0]).toEqual({
        project: {
            name: 'private',
            folders: ['/fixture/destination/private'],
            env: [],
        },
    });
});

test('GitHub picker explains signed out status and can retry', async ({
    page,
}) => {
    await openApp(page);
    await page.evaluate(() =>
        localStorage.setItem('github-signed-out', 'true'),
    );
    const dialog = page.getByRole('dialog');
    await expect
        .poll(async () => {
            if ((await dialog.count()) === 0)
                await page
                    .getByRole('button', { name: 'Thêm mới dự án' })
                    .click();
            return dialog.count();
        })
        .toBe(1);
    await dialog.getByRole('tab', { name: 'Git', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(
        'Chưa đăng nhập GitHub',
    );
    await expect(
        dialog.getByRole('button', { name: 'Sao chép', exact: true }),
    ).toBeDisabled();
    await page.evaluate(() => localStorage.removeItem('github-signed-out'));
    await dialog.getByRole('button', { name: 'Làm mới repository' }).click();
    await expect(
        dialog.getByRole('button', { name: /team\/private/ }),
    ).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/github-clone-picker/github.png',
    });
    await page.setViewportSize({ width: 390, height: 700 });
    await expect
        .poll(async () => {
            const bounds = await dialog.boundingBox();
            return (
                bounds !== null &&
                bounds.x >= 0 &&
                bounds.x + bounds.width <= 390 &&
                bounds.y >= 0 &&
                bounds.y + bounds.height <= 700
            );
        })
        .toBe(true);
});

test('terminal pane preview marks its actual tab position and preserves the shell', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(1);
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Alpha – Claude'),
        0.5,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    const terminalPane = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('terminal-tab-view') });
    const header = terminalPane.getByTestId('chat-split-pane-header');
    const space = page.getByTestId('titlebar-drop-space');
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    const from = await header.boundingBox();
    const destination = await space.boundingBox();
    if (!from || !destination) throw new Error('Missing drag bounds');
    const y = destination.y + destination.height / 2;
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(destination.x + destination.width * 0.25, y, {
        steps: 12,
    });
    await expect(ghost).toBeVisible();
    await expect(ghost).toContainText('Terminal 1');
    await expect(ghost).toHaveAttribute('aria-hidden', 'true');
    await expect
        .poll(() =>
            page.evaluate(() => window.getSelection()?.toString() ?? ''),
        )
        .toBe('');
    await page.screenshot({
        path: `.agents/storage/pane-nav-preview/after-${testInfo.project.name}.png`,
    });
    const first = await ghost.boundingBox();
    await page.mouse.move(destination.x + destination.width * 0.75, y, {
        steps: 8,
    });
    await expect
        .poll(async () => (await ghost.boundingBox())?.x ?? 0)
        .toBeCloseTo(first?.x ?? 0, 0);
    await page.keyboard.press('Escape');
    await expect(ghost).toHaveCount(0);
    await page.keyboard.down('Alt');
    await expect(ghost).toHaveCount(0);
    await page.keyboard.up('Alt');
    await page.mouse.up();
    expect(
        await page.evaluate(() =>
            document.body.style.getPropertyValue('-webkit-user-select'),
        ),
    ).not.toBe('none');
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(destination.x + destination.width * 0.6, y, {
        steps: 12,
    });
    await expect(ghost).toBeVisible();
    const previewBounds = await ghost.boundingBox();
    await page.mouse.up();
    await expect(ghost).toHaveCount(0);
    await expect(stripTab(page, 'Terminal 1')).toBeVisible();
    const actualBounds = await stripTab(page, 'Terminal 1').boundingBox();
    if (!previewBounds || !actualBounds)
        throw new Error('Missing preview or tab bounds');
    expect(Math.abs(previewBounds.x - actualBounds.x)).toBeLessThan(2);
    expect(Math.abs(previewBounds.width - actualBounds.width)).toBeLessThan(2);
    await expect(stripTab(page, 'Terminal 1')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    await expect(page.getByTestId('terminal-tab-view')).toBeVisible();
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(1);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('chat pane nav preview disappears outside the nav and after drop', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const header = page.locator(
        '[data-conversation="2"] [data-testid="chat-split-pane-header"]',
    );
    const space = page.getByTestId('titlebar-drop-space');
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    const from = await header.boundingBox();
    const target = await space.boundingBox();
    if (!from || !target) throw new Error('Missing drag bounds');
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 12 },
    );
    await expect(ghost).toBeVisible();
    await page.mouse.move(from.x + 40, from.y + 60, { steps: 8 });
    await expect(ghost).toHaveCount(0);
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 8 },
    );
    await expect(ghost).toBeVisible();
    const previewBounds = await ghost.boundingBox();
    await page.mouse.up();
    await expect(ghost).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(1);
    const actualBounds = await strip(page)
        .locator('[role="tab"][title*="Chat 2"]')
        .boundingBox();
    if (!previewBounds || !actualBounds)
        throw new Error('Missing chat preview or tab bounds');
    expect(Math.abs(previewBounds.x - actualBounds.x)).toBeLessThan(2);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('terminal nav preview matches its position when the remaining group stays open', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const group = page.getByTestId('titlebar-group-tab');
    await newTerminal(page);
    await dragTo(page, stripTab(page, 'Terminal 1'), group, 0.5, 0.5);
    await expect(group).toHaveAttribute('data-count', '3');
    const header = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('terminal-tab-view') })
        .getByTestId('chat-split-pane-header');
    const from = await header.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!from || !destination) throw new Error('Missing drag bounds');
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    const before = await ghost.boundingBox();
    await page.mouse.up();
    await expect(group).toHaveAttribute('data-count', '2');
    const terminal = stripTab(page, 'Terminal 1');
    await expect(terminal).toBeVisible();
    const after = await terminal.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(1);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('preview matches the tab after detaching a chat from another project', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        page
            .locator('aside[aria-label="Thanh bên"]')
            .getByRole('button', { name: /^Beta/ }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const header = page.locator(
        '[data-testid="chat-split-pane"][data-conversation="21"] [data-testid="chat-split-pane-header"]',
    );
    const from = await header.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!from || !destination) throw new Error('Missing drag bounds');
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const tab = strip(page).locator('[role="tab"][title*="Beta latest"]');
    await expect(tab).toBeVisible();
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('terminal nav preview matches the resulting tab when the tab strip overflows', async ({
    page,
}) => {
    await openApp(page, 900);
    await openChat(page, 'Chat 1');
    await newTerminal(page);
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Alpha – Claude'),
        0.5,
        0.5,
    );
    for (let index = 2; index <= 7; index += 1) {
        await page.keyboard.press('ControlOrMeta+t');
        await expect(stripTab(page, `Terminal ${index}`)).toHaveCount(1);
    }
    const group = page.getByTestId('titlebar-group-tab');
    await group.click();
    const header = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('terminal-tab-view') })
        .getByTestId('chat-split-pane-header');
    const from = await header.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!from || !destination) throw new Error('Missing drag bounds');
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    await page.evaluate(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                ),
            ),
    );
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const terminal = stripTab(page, 'Terminal 1');
    await expect(terminal).toBeVisible();
    const after = await terminal.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(7);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('detaching a terminal from another project previews and opens its tab', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ })
        .click();
    await openChat(page, 'Beta latest');
    await newTerminal(page);
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Beta – Claude'),
        0.5,
        0.5,
    );
    const group = page.getByTestId('titlebar-group-tab');
    await expect(group).toHaveAttribute('data-count', '2');
    await page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Alpha/ })
        .click();
    await group.click();
    const header = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('terminal-tab-view') })
        .getByTestId('chat-split-pane-header');
    const from = await header.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!from || !destination) throw new Error('Missing drag bounds');
    await page.mouse.move(from.x + 16, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const terminal = stripTab(page, 'Terminal 1');
    await expect(terminal).toBeVisible();
    const after = await terminal.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(1);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('dragging a grouped sidebar session shows its tab preview in the nav', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    const from = await sidebarChat(page, 'Chat 2').boundingBox();
    const target = await page.getByTestId('titlebar-drop-space').boundingBox();
    if (!from || !target) throw new Error('Missing drag bounds');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    await expect
        .poll(() =>
            page.evaluate(() => window.getSelection()?.toString() ?? ''),
        )
        .toBe('');
    await page.screenshot({
        path: `.agents/storage/pane-nav-preview/sidebar-${testInfo.project.name}.png`,
    });
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const tab = strip(page).locator('[role="tab"][title*="Chat 2"]');
    await expect(tab).toBeVisible();
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('dragging a project previews and opens its latest existing chat without creating one', async ({
    page,
}, testInfo) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    const project = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    const source = await project.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!source || !destination) throw new Error('Missing drag bounds');
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    const selectedBefore = (await commandCalls(page, 'projects_select')).length;
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    await expect(ghost).toBeVisible();
    await expect(ghost).toContainText('Beta');
    await expect
        .poll(() =>
            page.evaluate(() => window.getSelection()?.toString() ?? ''),
        )
        .toBe('');
    await page.screenshot({
        path: `.agents/storage/pane-nav-preview/project-${testInfo.project.name}.png`,
    });
    expect(
        (await commandCalls(page, 'chat_list')).filter(
            (args) => args.root === '/fixture/beta',
        ),
    ).toHaveLength(1);
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
    await page.keyboard.press('Escape');
    await expect(ghost).toHaveCount(0);
    await page.mouse.up();
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
    expect(await commandCalls(page, 'projects_select')).toHaveLength(
        selectedBefore,
    );
    await expect(project).not.toHaveAttribute('aria-current', 'true');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    await expect(ghost).toBeVisible();
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const tab = strip(page).locator('[role="tab"][title*="Beta latest"]');
    await expect(tab).toBeVisible();
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('dragging an empty project creates a chat only after drop', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await page.evaluate(() =>
        localStorage.setItem('fixture-empty-beta', 'true'),
    );
    await openChat(page, 'Chat 1');
    const project = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    const source = await project.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!source || !destination) throw new Error('Missing drag bounds');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
    const before = await ghost.boundingBox();
    await page.mouse.up();
    await expect
        .poll(async () => (await commandCalls(page, 'chat_new')).length)
        .toBe(1);
    const tab = strip(page).getByRole('tab', { name: /^Beta/ });
    await expect(tab).toBeVisible();
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
});

test('dropping a project over an existing group opens its latest chat separately', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const group = page.getByTestId('titlebar-group-tab');
    const project = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    const source = await project.boundingBox();
    const target = await group.boundingBox();
    if (!source || !target) throw new Error('Missing drag bounds');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const tab = strip(page).locator('[role="tab"][title*="Beta latest"]');
    await expect(tab).toBeVisible();
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    await expect(group).toHaveAttribute('data-count', '2');
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
});

test('a failed project chat lookup does not create a new conversation', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    await page.evaluate(() =>
        localStorage.setItem('fixture-beta-list-fails', 'true'),
    );
    const project = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    const source = await project.boundingBox();
    const target = await page.getByTestId('titlebar-drop-space').boundingBox();
    if (!source || !target) throw new Error('Missing drag bounds');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 12 },
    );
    await expect
        .poll(
            async () =>
                (await commandCalls(page, 'chat_list')).filter(
                    (args) => args.root === '/fixture/beta',
                ).length,
        )
        .toBeGreaterThan(0);
    await page.mouse.up();
    await expect(page.getByText('fixture.list_failed')).toBeVisible();
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
});

test('dragging a project whose latest chat is grouped detaches that chat without creating another', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    const project = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    await dragTo(
        page,
        project,
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="21"]'),
    ).toBeVisible();
    const source = await project.boundingBox();
    const destination = await page
        .getByTestId('titlebar-drop-space')
        .boundingBox();
    if (!source || !destination) throw new Error('Missing drag bounds');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        destination.x + destination.width / 2,
        destination.y + destination.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toBeVisible();
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const tab = strip(page).locator('[role="tab"][title*="Beta latest"]');
    await expect(tab).toBeVisible();
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    await expect(page.getByTestId('titlebar-group-tab')).toHaveCount(0);
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
    expect(await commandCalls(page, 'chat_delete')).toHaveLength(0);
});

test('project preview uses the last conversation CLI when it differs from the default', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await page.evaluate(() =>
        localStorage.setItem('fixture-beta-codex', 'true'),
    );
    await openChat(page, 'Chat 1');
    const source = await page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ })
        .boundingBox();
    const target = await page.getByTestId('titlebar-drop-space').boundingBox();
    if (!source || !target) throw new Error('Missing drag bounds');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 12 },
    );
    const ghost = page.getByTestId('titlebar-pane-drop-preview');
    await expect(ghost).toContainText('Beta – Codex');
    const before = await ghost.boundingBox();
    await page.mouse.up();
    const tab = strip(page).locator('[role="tab"][title*="Beta latest"]');
    await expect(tab).toHaveAttribute('aria-label', 'Beta – Codex');
    const after = await tab.boundingBox();
    if (!before || !after) throw new Error('Missing preview or tab bounds');
    expect(Math.abs(before.x - after.x)).toBeLessThan(2);
    expect(Math.abs(before.width - after.width)).toBeLessThan(2);
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
});

test('a slow preview shows loading and does not block dropping an existing project chat', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    await page.evaluate(() =>
        localStorage.setItem('fixture-slow-settings', 'true'),
    );
    const source = await page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ })
        .boundingBox();
    const target = await page.getByTestId('titlebar-drop-space').boundingBox();
    if (!source || !target) throw new Error('Missing drag bounds');
    await page.mouse.move(
        source.x + source.width / 2,
        source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        target.x + target.width / 2,
        target.y + target.height / 2,
        { steps: 12 },
    );
    await expect(
        page.getByTestId('titlebar-project-preview-loading'),
    ).toBeVisible();
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
    await page.mouse.up();
    await expect(
        page.getByTestId('titlebar-project-preview-loading'),
    ).toHaveCount(0);
    await expect(
        strip(page).locator('[role="tab"][title*="Beta latest"]'),
    ).toBeVisible();
    expect(await commandCalls(page, 'chat_new')).toHaveLength(0);
});
