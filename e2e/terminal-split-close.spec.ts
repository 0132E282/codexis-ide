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
                    case 'project_code_window_open':
                        return Array.isArray(args.roots) &&
                            args.roots.length > 1
                            ? args.roots.join('\n')
                            : (args.root ?? alpha);
                    case 'terminal_window_root':
                        return alpha;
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

test('a new terminal is a separate tab until dropped into the split and its pane close ends it', async ({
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
    const group = page.getByTestId('titlebar-group-tab');
    await newTerminal(page);
    const terminalTab = stripTab(page, 'Terminal 1');
    await expect(terminalTab).toBeVisible();
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(group).toHaveAttribute('data-count', '2');
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(1);
    await dragTo(page, terminalTab, group, 0.5, 0.5);
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(3);
    await expect(terminalTab).toHaveCount(0);
    const terminalPane = page
        .getByTestId('chat-split-pane')
        .filter({ has: page.getByTestId('terminal-tab-view') });
    await expect(terminalPane).toBeVisible();
    await terminalPane
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await expect(terminalTab).toHaveCount(0);
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_close')).length)
        .toBe(1);
});

test('new chat from the tab menu opens separately and preserves the split', async ({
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
    await expect(group).toHaveAttribute('data-count', '2');
    await openPlusMenu(page);
    await page.getByRole('menuitem', { name: /^Chat/ }).click();
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(group).toHaveAttribute('data-count', '2');
    await group.click();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="1"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="chat-split-pane"][data-conversation="2"]'),
    ).toBeVisible();
});

test('the file placement menu opens a separate code window and restores the split', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    const beta = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    await dragTo(
        page,
        beta,
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await openPlusMenu(page);
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    const toolbar = grid.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    await expect(toolbar).toBeVisible();
    await toolbar.evaluate((element) =>
        element.setAttribute('data-test-preserved', 'yes'),
    );
    await toolbar
        .getByRole('button', {
            name: 'Kéo hoặc bấm để chuyển cây tệp sang bên kia',
        })
        .click();
    await page
        .getByRole('menuitem', { name: 'Tách ra thành cửa sổ riêng' })
        .click();
    await expect
        .poll(
            async () =>
                (await commandCalls(page, 'project_code_window_open')).length,
        )
        .toBe(1);
    const [args] = await commandCalls(page, 'project_code_window_open');
    expect(args.roots).toEqual(['/fixture/alpha', '/fixture/beta']);
    await expect(toolbar).toBeHidden();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await page.evaluate(() =>
        window.__emit('code-window-closed', '/fixture/alpha\n/fixture/beta'),
    );
    await expect(toolbar).toBeVisible();
    await expect(toolbar).toHaveAttribute('data-test-preserved', 'yes');
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
});

test('the separate code window keeps tree and changes navigation for the project', async ({
    page,
}) => {
    await openApp(page);
    await page.goto('/?view=code');
    const treeTabs = page.getByRole('tablist', { name: 'Chế độ xem tệp' });
    await expect(
        treeTabs.getByRole('tab', { name: 'Cây tệp' }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('README.md').first()).toBeVisible();
    await treeTabs.getByRole('tab', { name: /^Thay đổi/ }).click();
    await expect(
        page.getByRole('navigation', { name: 'Thay đổi', exact: true }),
    ).toBeVisible();
    await expect(
        page.getByRole('navigation', { name: 'Cây thư mục', exact: true }),
    ).toHaveCount(0);
    await treeTabs.getByRole('tab', { name: 'Cây tệp' }).click();
    await expect(page.getByText('README.md').first()).toBeVisible();
});

test('file placement menu uses labeled icons on one row and moves the tree', async ({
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
    await openPlusMenu(page);
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    const toolbar = grid.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    const trigger = toolbar.getByRole('button', {
        name: 'Kéo hoặc bấm để chuyển cây tệp sang bên kia',
    });
    await trigger.click();
    const left = page.getByRole('menuitemradio', { name: 'Trái' });
    const right = page.getByRole('menuitemradio', { name: 'Phải' });
    const separate = page.getByRole('menuitem', {
        name: 'Tách ra thành cửa sổ riêng',
    });
    await expect(left).toHaveAttribute('aria-checked', 'true');
    await expect(right).toHaveAttribute('aria-checked', 'false');
    await expect(left).toHaveAttribute('title', 'Trái');
    await expect(right).toHaveAttribute('title', 'Phải');
    await expect(separate).toHaveAttribute(
        'title',
        'Tách ra thành cửa sổ riêng',
    );
    await expect(left).toHaveText('');
    await expect(right).toHaveText('');
    await expect(separate).toHaveText('');
    const boxes = await Promise.all([
        left.boundingBox(),
        right.boundingBox(),
        separate.boundingBox(),
    ]);
    if (boxes.some((box) => box === null))
        throw new Error('menu items missing');
    expect(Math.abs(boxes[0]!.y - boxes[1]!.y)).toBeLessThan(3);
    expect(Math.abs(boxes[1]!.y - boxes[2]!.y)).toBeLessThan(3);
    expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
    await left.focus();
    await page.keyboard.press('ArrowRight');
    await expect(right).toBeFocused();
    await page.keyboard.press('Enter');
    await expect
        .poll(() =>
            page.evaluate(() =>
                localStorage.getItem('ide.placement.file-tree'),
            ),
        )
        .toBe('right');
    await trigger.click();
    await expect(
        page.getByRole('menuitemradio', { name: 'Phải' }),
    ).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemradio', { name: 'Trái' }).click();
    await expect
        .poll(() =>
            page.evaluate(() =>
                localStorage.getItem('ide.placement.file-tree'),
            ),
        )
        .toBe('left');
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
});

test('the detached terminal window exposes only Terminal and keeps terminal actions', async ({
    page,
}) => {
    await openApp(page);
    await page.goto('/?terminal&tab=plans');
    const panel = page.getByRole('region', { name: 'Bảng dưới' });
    const header = panel.locator('header').first();
    const tabs = panel.getByRole('tablist', { name: 'Bảng dưới' });
    await expect(tabs.getByRole('tab')).toHaveCount(1);
    await expect(tabs.getByRole('tab', { name: 'Terminal' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect(
        panel.getByRole('button', { name: 'Thêm terminal' }),
    ).toBeVisible();
    await expect(
        header.getByRole('button', { name: 'Chia đôi terminal' }),
    ).toBeVisible();
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(1);
    await panel.getByRole('button', { name: 'Thêm terminal' }).click();
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(2);
    await header.getByRole('button', { name: 'Chia đôi terminal' }).click();
    await expect(
        header.getByRole('button', { name: 'Chia đôi terminal' }),
    ).toHaveAttribute('aria-pressed', 'true');
});

test('the separate code window has no terminal panel or hidden shell', async ({
    page,
}) => {
    await openApp(page);
    await page.goto('/?view=code');
    await expect(page.getByRole('region', { name: 'Bảng dưới' })).toHaveCount(
        0,
    );
    await expect(
        page.getByRole('button', { name: 'Terminal', exact: true }),
    ).toHaveCount(0);
    await expect(
        page.getByRole('region', { name: 'Nội dung tệp' }),
    ).toBeVisible();
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(0);
});

test('code window keeps a resizable narrow tree and space for the editor before and after opening a file', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await page.setViewportSize({ width: 1230, height: 900 });
    await page.goto('/?view=code');
    const tree = page.getByRole('complementary', { name: /Cây thư mục/ });
    const editor = page.getByRole('region', { name: 'Nội dung tệp' });
    await expect(tree).toBeVisible();
    await expect(editor).toBeVisible();
    await expect(editor.getByText('Tệp đang mở sẽ hiện ở đây')).toBeVisible();
    await expect
        .poll(async () => Math.round((await tree.boundingBox())?.width ?? 0))
        .toBeLessThanOrEqual(320);
    await expect
        .poll(async () => Math.round((await editor.boundingBox())?.width ?? 0))
        .toBeGreaterThan(600);
    const divider = page.getByRole('separator', {
        name: 'Đổi độ rộng cây thư mục',
    });
    await expect(divider).toBeVisible();
    await divider.hover();
    const beforeTree = await tree.boundingBox();
    const beforeEditor = await editor.boundingBox();
    const handle = await divider.boundingBox();
    if (!beforeTree || !beforeEditor || !handle)
        throw new Error('missing layout');
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 10 });
    await page.mouse.up();
    await expect
        .poll(async () => Math.round((await tree.boundingBox())?.width ?? 0))
        .toBeGreaterThan(beforeTree.width + 50);
    await expect
        .poll(async () => Math.round((await editor.boundingBox())?.width ?? 0))
        .toBeLessThan(beforeEditor.width - 50);
    await tree.getByText('README.md').first().click();
    await expect(editor.getByRole('tab', { name: /README\.md/ })).toBeVisible();
    await expect
        .poll(async () => Math.round((await tree.boundingBox())?.width ?? 0))
        .toBeLessThanOrEqual(400);
    await expect
        .poll(async () => Math.round((await editor.boundingBox())?.width ?? 0))
        .toBeGreaterThan(600);
});
