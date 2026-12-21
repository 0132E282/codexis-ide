import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// * Dragging chats and projects onto the main area tiles the screen as macOS does; the backend is stubbed and keeps the saved split in localStorage, so a reload reads it back.

async function openApp(
    page: Page,
    withChanges = false,
    withDeleted = false,
    delayChatLoad = false,
    quotaScenario: 'available' | 'missing' | 'saved' | 'manual' | null = null,
) {
    await page.addInitScript(
        ({ withChanges, withDeleted, delayChatLoad, quotaScenario }) => {
            localStorage.setItem('codexis.onboarding.completed', 'true');
            localStorage.setItem('codexis.language', 'vi');
            if (quotaScenario === 'saved') {
                localStorage.setItem(
                    'codexis.chat.selection:["/fixture/alpha",99]',
                    JSON.stringify({ cli: 'claude', model: 'opus' }),
                );
            }

            const alpha = '/fixture/alpha';
            const beta = '/fixture/beta';
            const conversations: Record<
                string,
                { id: number; title: string }[]
            > = {
                [alpha]: [1, 2, 3, 4, 5].map((id) => ({
                    id,
                    title: `Chat ${id}`,
                })),
                [beta]: [21, 22, 23, 24].map((id) => ({
                    id,
                    title: `Beta ${id}`,
                })),
            };
            const titleOf = (id: number) =>
                Object.values(conversations)
                    .flat()
                    .find((conversation) => conversation.id === id)?.title ??
                '';
            let releaseChatLoad: (() => void) | undefined;
            const chatLoadReady = new Promise<void>((resolve) => {
                releaseChatLoad = resolve;
            });
            Object.assign(window, {
                __releaseChatLoad: () => releaseChatLoad?.(),
            });
            let callbackId = 0;
            let activeRoot = alpha;
            const calls: { command: string; args: Record<string, unknown> }[] =
                [];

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
                                ...(quotaScenario
                                    ? [
                                          {
                                              provider: 'codex',
                                              installed: true,
                                              loggedIn: true,
                                              account: null,
                                              details: [],
                                          },
                                      ]
                                    : []),
                            ];
                        case 'profiles_list':
                            return [];
                        case 'claude_usage_profile':
                            if (!quotaScenario) return null;
                            return [
                                {
                                    label: 'Current session',
                                    percent: 0,
                                    resets: null,
                                },
                                {
                                    label: 'Current week (all models)',
                                    percent: 100,
                                    resets: null,
                                },
                            ];
                        case 'codex_usage_profile':
                            if (!quotaScenario) return null;
                            if (quotaScenario === 'manual') await chatLoadReady;
                            return quotaScenario === 'missing'
                                ? null
                                : [
                                      {
                                          label: 'Current session',
                                          percent: 10,
                                          resets: null,
                                      },
                                      {
                                          label: 'Current week (all models)',
                                          percent: 10,
                                          resets: null,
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
                                conversations[
                                    String(args.root ?? activeRoot)
                                ] ?? []
                            ).map((conversation) => ({
                                ...conversation,
                                updatedAt: 0,
                                turns: 1,
                            }));
                        case 'chat_load':
                            if (delayChatLoad) await chatLoadReady;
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
                            return {
                                paths: ['README.md', 'changed.ts'],
                                truncated: false,
                            };
                        case 'workspace_create':
                            return args.name;
                        case 'local_changes':
                            return {
                                git: true,
                                files: withChanges
                                    ? [
                                          {
                                              path: 'changed.ts',
                                              status: 'M',
                                              added: 1,
                                              removed: 0,
                                          },
                                          ...(withDeleted
                                              ? [
                                                    {
                                                        path: 'deleted.ts',
                                                        status: 'D',
                                                        added: 0,
                                                        removed: 1,
                                                    },
                                                ]
                                              : []),
                                      ]
                                    : [],
                            };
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
                        case 'git_outgoing':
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
        },
        { withChanges, withDeleted, delayChatLoad, quotaScenario },
    );
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/');
}

const sidebarChat = (page: Page, title: string) =>
    page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: title, exact: true });

const splitPanes = (page: Page) => page.getByTestId('chat-split-pane');
const paneOf = (page: Page, conversation: number) =>
    page.locator(
        `[data-testid="chat-split-pane"][data-conversation="${conversation}"]`,
    );

/** Conversation → tile ("column,row,columnSpan,rowSpan") of every pane on screen. */
async function layoutOf(page: Page) {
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
async function dragOver(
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
async function drop(page: Page, alt: boolean) {
    await page.mouse.up();

    if (alt) {
        await page.keyboard.up('Alt');
    }
}

async function dragAndDrop(
    page: Page,
    source: Locator,
    target: Locator,
    x: number,
    y: number,
    alt = false,
) {
    await drop(page, await dragOver(page, source, target, x, y, alt));
}

/** Opens a chat on its own and waits until the app knows it is the one shown (the pane a drop starts from). */
async function openChat(page: Page, title: string) {
    await sidebarChat(page, title).click();
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
    await expect(sidebarChat(page, title)).toHaveAttribute(
        'aria-current',
        'true',
    );
}

const openChatOne = (page: Page) => openChat(page, 'Chat 1');

test('a new session adds the missing project and reports a full split', async ({
    page,
}) => {
    await openApp(page);
    await openChatOne(page);
    const beta = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    await dragAndDrop(
        page,
        beta,
        page.getByTestId('single-chat-drop-area'),
        0.95,
        0.5,
    );
    await expect(paneOf(page, 21)).toBeVisible();
    await dragAndDrop(page, beta, paneOf(page, 21), 0.5, 0.5, true);
    await expect(paneOf(page, 22)).toBeVisible();
    await paneOf(page, 1)
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await expect(splitPanes(page)).toHaveCount(2);
    await page.getByRole('button', { name: 'Cuộc trò chuyện mới' }).click();
    await expect(paneOf(page, 77)).toBeVisible();
    await expect(paneOf(page, 21)).toBeVisible();
    await expect(paneOf(page, 22)).toBeVisible();
    await dragAndDrop(page, beta, paneOf(page, 21), 0.5, 0.5, true);
    await expect(paneOf(page, 23)).toBeVisible();
    await paneOf(page, 77)
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await dragAndDrop(page, beta, paneOf(page, 21), 0.5, 0.5, true);
    await expect(paneOf(page, 24)).toBeVisible();
    await expect(splitPanes(page)).toHaveCount(4);
    const before = await layoutOf(page);
    await page.getByRole('button', { name: 'Cuộc trò chuyện mới' }).click();
    await expect.poll(() => layoutOf(page)).toEqual(before);
    await expect(
        page.getByText('Màn hình chia có tối đa 4 khung chat'),
    ).toBeVisible();
});

test('dragging a pane header does not select chat text', async ({ page }) => {
    await openApp(page);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.95,
        0.5,
    );
    const source = paneOf(page, 1).getByTestId('chat-split-pane-title');
    const from = await source.boundingBox();
    if (from === null) throw new Error('Missing pane');
    await page.mouse.move(from.x + 25, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + from.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect
        .poll(() =>
            page.evaluate(() => window.getSelection()?.toString() ?? ''),
        )
        .toBe('');
    await expect(paneOf(page, 1)).toHaveCount(1);
    await dragAndDrop(
        page,
        paneOf(page, 1).getByTestId('chat-split-pane-header'),
        paneOf(page, 2),
        0.5,
        0.5,
    );
    await expect(splitPanes(page)).toHaveCount(2);
});

test('file tree close button works inside a split without changing its panes', async ({
    page,
}) => {
    await openApp(page);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const layout = await layoutOf(page);
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    const toolbar = grid.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole('button', { name: 'Ẩn khung tệp' }).click();
    await expect(toolbar).toBeHidden();
    await expect.poll(() => layoutOf(page)).toEqual(layout);
    await grid.getByRole('button', { name: 'Mở cây thư mục' }).first().click();
    await expect(toolbar).toBeVisible();
    await expect.poll(() => layoutOf(page)).toEqual(layout);
});

test('new file is available through the tree context menu, not the toolbar', async ({
    page,
}) => {
    await openApp(page);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    const toolbar = grid.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    await expect(toolbar.getByRole('button', { name: 'Tệp mới…' })).toHaveCount(
        0,
    );
    await grid
        .getByRole('button', { name: /README\.md/ })
        .first()
        .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Tệp mới…' }).click();
    const name = grid.getByRole('textbox', { name: 'Tên tệp mới' });
    await name.fill('example.txt');
    await name.press('Enter');
    await expect
        .poll(() =>
            page.evaluate(() =>
                (
                    window as unknown as {
                        __calls: {
                            command: string;
                            args: Record<string, unknown>;
                        }[];
                    }
                ).__calls.filter((call) => call.command === 'workspace_create'),
            ),
        )
        .toEqual([
            expect.objectContaining({
                args: expect.objectContaining({
                    folder: '',
                    name: 'example.txt',
                    isFolder: false,
                    root: '/fixture/alpha',
                }),
            }),
        ]);
});

for (const withChanges of [false, true]) {
    test(`file navigation switches between tree and ${withChanges ? 'changed files' : 'empty changes'}`, async ({
        page,
    }) => {
        await openApp(page, withChanges);
        await openChatOne(page);
        await dragAndDrop(
            page,
            sidebarChat(page, 'Chat 2'),
            page.getByTestId('single-chat-drop-area'),
            0.92,
            0.5,
        );
        await page.getByTestId('titlebar-new-tab').click();
        await page.getByTestId('titlebar-panel-files').click();
        const grid = page.getByTestId('chat-grid');
        const tabs = grid.getByRole('tablist', { name: 'Chế độ xem tệp' });
        await expect(
            tabs.getByRole('tab', { name: 'Cây tệp' }),
        ).toHaveAttribute('aria-selected', 'true');
        const tree = grid.getByRole('navigation', {
            name: 'Cây thư mục',
            exact: true,
        });
        await expect(tree.getByText('README.md')).toBeVisible();
        await expect(tree.getByText('changed.ts')).toBeVisible();
        await tabs.getByRole('tab', { name: /^Thay đổi/ }).click();
        await expect(tree).toHaveCount(0);
        const changes = grid.getByRole('navigation', {
            name: 'Thay đổi',
            exact: true,
        });
        await expect(changes).toBeVisible();
        await expect(changes.getByText('README.md')).toHaveCount(0);
        if (withChanges) {
            await expect(changes.getByText('changed.ts')).toBeVisible();
            await changes
                .getByRole('textbox', { name: 'Tìm tệp đã thay đổi' })
                .fill('not-found');
            await expect(
                changes.getByText('Không có tệp nào khớp bộ lọc.'),
            ).toBeVisible();
        } else
            await expect(changes.getByText(/không có thay đổi/i)).toBeVisible();
        await tabs.getByRole('tab', { name: /^Thay đổi/ }).press('ArrowLeft');
        await expect(tabs.getByRole('tab', { name: 'Cây tệp' })).toBeFocused();
        await expect(tree.getByText('README.md')).toBeVisible();
        await expect(splitPanes(page)).toHaveCount(2);
    });
}

test('file navigation labels stay on one line without covering toolbar actions', async ({
    page,
}) => {
    await openApp(page, true);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    const tabs = grid.getByRole('tablist', { name: 'Chế độ xem tệp' });
    const first = tabs.getByRole('tab', { name: 'Cây tệp' });
    const second = tabs.getByRole('tab', { name: /^Thay đổi/ });
    await expect(second).toContainText('(1)');
    for (const tab of [first, second]) {
        const lines = await tab.evaluate((node) => {
            const positions: number[] = [];
            for (const child of node.childNodes) {
                if (
                    child.nodeType === Node.TEXT_NODE &&
                    child.textContent?.trim()
                ) {
                    const range = document.createRange();
                    range.selectNodeContents(child);
                    positions.push(
                        ...Array.from(range.getClientRects(), (rect) =>
                            Math.round(rect.top),
                        ),
                    );
                }
            }
            return new Set(positions).size;
        });
        expect(lines).toBe(1);
    }
    const firstBox = await first.boundingBox();
    const secondBox = await second.boundingBox();
    const close = grid
        .getByRole('toolbar', { name: 'Công cụ cây thư mục' })
        .getByRole('button', { name: 'Ẩn khung tệp' });
    const closeBox = await close.boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(closeBox).not.toBeNull();
    expect(firstBox!.y).toBe(secondBox!.y);
    expect(firstBox!.x + firstBox!.width).toBeLessThanOrEqual(secondBox!.x + 1);
    expect(
        secondBox!.y >= closeBox!.y + closeBox!.height ||
            secondBox!.x + secondBox!.width <= closeBox!.x,
    ).toBe(true);
    await expect(close).toBeEnabled();
});

test('a changed file opens in the editor and a deleted file stays unavailable', async ({
    page,
}) => {
    await openApp(page, true, true);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    await grid.getByRole('tab', { name: /^Thay đổi/ }).click();
    const changes = grid.getByRole('navigation', {
        name: 'Thay đổi',
        exact: true,
    });
    const deleted = changes.getByRole('button', { name: /deleted\.ts/ });
    await expect(deleted).toBeDisabled();
    await expect(deleted).toHaveAttribute('title', /Tệp đã xóa/);
    await changes.getByRole('button', { name: /changed\.ts/ }).click();
    await expect(grid.getByRole('tab', { name: /^Thay đổi/ })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect(
        changes.getByRole('button', { name: /changed\.ts/ }),
    ).toBeVisible();
    await expect(
        grid.getByRole('region', { name: 'Nội dung tệp' }),
    ).toBeVisible();
    await expect(grid.getByRole('tab', { name: /changed\.ts/ })).toBeVisible();
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (
                        window as unknown as {
                            __calls: {
                                command: string;
                                args: { path?: string };
                            }[];
                        }
                    ).__calls.filter(
                        (call) =>
                            call.command === 'workspace_read' &&
                            call.args.path === 'changed.ts',
                    ).length,
            ),
        )
        .toBeGreaterThan(0);
    const reads = await page.evaluate(
        () =>
            (
                window as unknown as {
                    __calls: { command: string; args: { path?: string } }[];
                }
            ).__calls.filter(
                (call) =>
                    call.command === 'workspace_read' &&
                    call.args.path === 'deleted.ts',
            ).length,
    );
    expect(reads).toBe(0);
});

test('tree and changes tabs switch repeatedly after opening a changed file', async ({
    page,
}) => {
    await openApp(page, true);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    const tabs = grid.getByRole('tablist', { name: 'Chế độ xem tệp' });
    const tree = tabs.getByRole('tab', { name: 'Cây tệp' });
    const changes = tabs.getByRole('tab', { name: /^Thay đổi/ });
    const beforeChanges = await tabs.boundingBox();
    await changes.click();
    const afterChanges = await tabs.boundingBox();
    expect(beforeChanges).not.toBeNull();
    expect(afterChanges).not.toBeNull();
    expect(Math.abs(afterChanges!.width - beforeChanges!.width)).toBeLessThan(
        2,
    );
    await grid
        .getByRole('navigation', { name: 'Thay đổi', exact: true })
        .getByRole('button', { name: /changed\.ts/ })
        .click();
    await expect(changes).toHaveAttribute('aria-selected', 'true');
    await expect(
        grid.getByRole('region', { name: 'Nội dung tệp' }),
    ).toBeVisible();
    const initialTabBounds = await tabs.boundingBox();
    expect(initialTabBounds).not.toBeNull();
    for (let index = 0; index < 4; index++) {
        await tree.click();
        await expect(tree).toHaveAttribute('aria-selected', 'true');
        await expect(
            grid
                .getByRole('navigation', { name: 'Cây thư mục', exact: true })
                .getByText('README.md'),
        ).toBeVisible();
        await changes.click();
        await expect(changes).toHaveAttribute('aria-selected', 'true');
        await expect(
            grid
                .getByRole('navigation', { name: 'Thay đổi', exact: true })
                .getByText('changed.ts'),
        ).toBeVisible();
        const currentBounds = await tabs.boundingBox();
        expect(currentBounds).not.toBeNull();
        expect(Math.abs(currentBounds!.x - initialTabBounds!.x)).toBeLessThan(
            2,
        );
        expect(Math.abs(currentBounds!.y - initialTabBounds!.y)).toBeLessThan(
            2,
        );
    }
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-changes').click();
    await expect(
        grid.getByRole('region', { name: 'Thay đổi so với git' }),
    ).toBeVisible();
});

test('the tree divider in a split resizes the tree in both directions within its limits', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page, true);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    await grid.getByRole('tab', { name: /^Thay đổi/ }).click();
    await grid
        .getByRole('navigation', { name: 'Thay đổi', exact: true })
        .getByRole('button', { name: /changed\.ts/ })
        .click();
    const separator = grid.getByRole('separator', {
        name: 'Đổi độ rộng cây thư mục',
    });
    await expect(separator).toBeVisible();
    await expect
        .poll(async () => Number(await separator.getAttribute('aria-valuemax')))
        .toBeGreaterThan(256);
    await separator.hover();
    const start = Number(await separator.getAttribute('aria-valuenow'));
    const rect = await separator.boundingBox();
    if (rect === null) throw new Error('separator missing');
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 10 });
    await page.mouse.up();
    await expect
        .poll(async () => Number(await separator.getAttribute('aria-valuenow')))
        .toBeGreaterThan(start + 50);
    const wider = Number(await separator.getAttribute('aria-valuenow'));
    await separator.hover();
    await expect
        .poll(async () =>
            Math.round(
                (await separator.locator('..').boundingBox())?.width ?? 0,
            ),
        )
        .toBe(wider);
    const second = await separator.boundingBox();
    if (second === null) throw new Error('separator missing after resize');
    await page.mouse.move(second.x + second.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(second.x + second.width / 2 - 100, y, { steps: 10 });
    await page.mouse.up();
    await expect
        .poll(async () => Number(await separator.getAttribute('aria-valuenow')))
        .toBeLessThan(wider - 50);
    await expect
        .poll(async () => Number(await separator.getAttribute('aria-valuenow')))
        .toBeGreaterThanOrEqual(256);
    await separator.hover();
    const limitStart = await separator.boundingBox();
    if (limitStart === null) throw new Error('separator missing before limit');
    await page.mouse.move(limitStart.x + limitStart.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(limitStart.x + limitStart.width / 2 + 1000, y, {
        steps: 10,
    });
    await page.mouse.up();
    await expect
        .poll(async () => Number(await separator.getAttribute('aria-valuenow')))
        .toBe(Number(await separator.getAttribute('aria-valuemax')));
    await expect(splitPanes(page)).toHaveCount(2);
});

test('dragging the outer file divider keeps the editor and chats aligned live', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() =>
        localStorage.setItem('ide.width.grid-files', '500'),
    );
    await openApp(page, true);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    await grid.getByText('README.md').first().click();
    const files = grid.getByRole('complementary', { name: 'Tệp' });
    const editor = grid.getByRole('region', { name: 'Nội dung tệp' });
    const chats = grid.getByTestId('chat-split');
    const divider = grid.getByRole('separator', {
        name: 'Đổi độ rộng các khung chat',
    });
    await expect(editor).toBeVisible();
    await divider.hover();
    const rect = await divider.boundingBox();
    const initial = await files.boundingBox();
    if (rect === null || initial === null) throw new Error('missing divider');
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 12 });
    await expect
        .poll(async () => Math.round((await files.boundingBox())?.width ?? 0))
        .toBeGreaterThan(initial.width + 50);
    const wideFiles = await files.boundingBox();
    const wideChats = await chats.boundingBox();
    const wideEditor = await editor.boundingBox();
    const wideDivider = await divider.boundingBox();
    if (!wideFiles || !wideChats || !wideEditor || !wideDivider)
        throw new Error('missing resized region');
    expect(Math.abs(wideFiles.x + wideFiles.width - wideChats.x)).toBeLessThan(
        3,
    );
    expect(
        Math.abs(wideDivider.x + wideDivider.width / 2 - wideChats.x),
    ).toBeLessThan(6);
    expect(
        Math.abs(wideEditor.x + wideEditor.width - wideChats.x),
    ).toBeLessThan(3);
    await page.mouse.move(x + 600, y, { steps: 12 });
    await expect
        .poll(async () => Number(await divider.getAttribute('aria-valuenow')))
        .toBe(Number(await divider.getAttribute('aria-valuemax')));
    const maxFiles = await files.boundingBox();
    const maxChats = await chats.boundingBox();
    if (!maxFiles || !maxChats) throw new Error('missing maximum regions');
    expect(Math.abs(maxFiles.x + maxFiles.width - maxChats.x)).toBeLessThan(3);
    await page.mouse.move(x - 60, y, { steps: 12 });
    await expect
        .poll(async () => Math.round((await files.boundingBox())?.width ?? 0))
        .toBeLessThan(initial.width - 40);
    const narrowFiles = await files.boundingBox();
    const narrowChats = await chats.boundingBox();
    const narrowEditor = await editor.boundingBox();
    if (!narrowFiles || !narrowChats || !narrowEditor)
        throw new Error('missing narrowed region');
    expect(
        Math.abs(narrowFiles.x + narrowFiles.width - narrowChats.x),
    ).toBeLessThan(3);
    expect(
        Math.abs(narrowEditor.x + narrowEditor.width - narrowChats.x),
    ).toBeLessThan(3);
    await page.mouse.move(x - 500, y, { steps: 12 });
    await expect
        .poll(async () => Number(await divider.getAttribute('aria-valuenow')))
        .toBe(320);
    const minFiles = await files.boundingBox();
    const minChats = await chats.boundingBox();
    if (!minFiles || !minChats) throw new Error('missing minimum regions');
    expect(Math.abs(minFiles.x + minFiles.width - minChats.x)).toBeLessThan(3);
    await page.mouse.up();
    await expect(splitPanes(page)).toHaveCount(2);
});

test('outer file divider stays aligned with the chats when files are on the right', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
        localStorage.setItem('ide.width.grid-files', '500');
        localStorage.setItem('ide.placement.file-tree', 'right');
    });
    await openApp(page, true);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    await grid.getByText('README.md').first().click();
    const files = grid.getByRole('complementary', { name: 'Tệp' });
    const editor = grid.getByRole('region', { name: 'Nội dung tệp' });
    const chats = grid.getByTestId('chat-split');
    const divider = grid.getByRole('separator', {
        name: 'Đổi độ rộng các khung chat',
    });
    await expect(editor).toBeVisible();
    await divider.hover();
    const start = await files.boundingBox();
    const handle = await divider.boundingBox();
    if (!start || !handle) throw new Error('missing initial regions');
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 80, y, { steps: 12 });
    await expect
        .poll(async () => Math.round((await files.boundingBox())?.width ?? 0))
        .toBeGreaterThan(start.width + 50);
    const wideFiles = await files.boundingBox();
    const wideEditor = await editor.boundingBox();
    const wideChats = await chats.boundingBox();
    if (!wideFiles || !wideEditor || !wideChats)
        throw new Error('missing resized regions');
    expect(Math.abs(wideChats.x + wideChats.width - wideFiles.x)).toBeLessThan(
        3,
    );
    expect(Math.abs(wideEditor.x - wideFiles.x)).toBeLessThan(3);
    await page.mouse.up();
});

for (const viewportWidth of [1600, 1000, 800]) {
    for (const placement of ['left', 'right'] as const) {
        test(`maximum files width leaves chat visible at ${viewportWidth}px on the ${placement}`, async ({
            page,
        }) => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.addInitScript((placement) => {
                localStorage.setItem('ide.width.grid-files', '500');
                localStorage.setItem('ide.placement.file-tree', placement);
            }, placement);
            await openApp(page);
            await page.setViewportSize({ width: viewportWidth, height: 900 });
            await openChatOne(page);
            await dragAndDrop(
                page,
                sidebarChat(page, 'Chat 2'),
                page.getByTestId('single-chat-drop-area'),
                0.92,
                0.5,
            );
            await page.getByTestId('titlebar-new-tab').click();
            await page.getByTestId('titlebar-panel-files').click();
            const grid = page.getByTestId('chat-grid');
            await grid.getByText('README.md').first().click();
            const files = grid.getByRole('complementary', { name: 'Tệp' });
            const chats = grid.getByTestId('chat-split');
            const divider = grid.getByRole('separator', {
                name: 'Đổi độ rộng các khung chat',
            });
            await expect(files).toBeVisible();
            await divider.hover();
            const box = await divider.boundingBox();
            if (!box) throw new Error('missing divider');
            const x = box.x + box.width / 2;
            const y = box.y + box.height / 2;
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(
                placement === 'left' ? viewportWidth - 2 : 2,
                y,
                { steps: 12 },
            );
            const max = Number(await divider.getAttribute('aria-valuemax'));
            await expect
                .poll(async () =>
                    Number(await divider.getAttribute('aria-valuenow')),
                )
                .toBe(max);
            const fileBox = await files.boundingBox();
            const chatBox = await chats.boundingBox();
            if (!fileBox || !chatBox) throw new Error('missing regions');
            const available = fileBox.width + chatBox.width;
            const reserve = Math.min(2 * 288, available * 0.6);
            expect(chatBox.width).toBeGreaterThanOrEqual(reserve - 2);
            const paneWidths = await splitPanes(page).evaluateAll((panes) =>
                panes.map((pane) => pane.getBoundingClientRect().width),
            );
            expect(paneWidths).toHaveLength(2);
            for (const width of paneWidths) {
                expect(width).toBeGreaterThanOrEqual(reserve / 2 - 2);
            }
            expect(
                Math.abs(
                    placement === 'left'
                        ? fileBox.x + fileBox.width - chatBox.x
                        : chatBox.x + chatBox.width - fileBox.x,
                ),
            ).toBeLessThan(3);
            await page.mouse.up();
        });
    }
}

test('closing the file tree removes its whole column and the editor fills the space', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    await grid.getByText('README.md').first().click();
    const files = grid.getByRole('complementary', { name: 'Tệp' });
    const editor = grid.getByRole('region', { name: 'Nội dung tệp' });
    const toolbar = grid.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    await expect(editor).toBeVisible();
    await toolbar.getByRole('button', { name: 'Ẩn khung tệp' }).click();
    await expect(toolbar).toBeHidden();
    await expect
        .poll(async () => {
            const fileBox = await files.boundingBox();
            const editorBox = await editor.boundingBox();
            return fileBox && editorBox
                ? Math.abs(fileBox.width - editorBox.width)
                : Infinity;
        })
        .toBeLessThan(3);
    await grid.getByRole('button', { name: 'Mở cây thư mục' }).first().click();
    await expect(toolbar).toBeVisible();
    await expect(editor).toBeVisible();
    await expect(splitPanes(page)).toHaveCount(2);
});

test('closing the right file tree leaves no strip and can be reopened', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() =>
        localStorage.setItem('ide.placement.file-tree', 'right'),
    );
    await openApp(page);
    await openChatOne(page);
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const grid = page.getByTestId('chat-grid');
    await grid.getByText('README.md').first().click();
    const files = grid.getByRole('complementary', { name: 'Tệp' });
    const editor = grid.getByRole('region', { name: 'Nội dung tệp' });
    const toolbar = grid.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    await toolbar.getByRole('button', { name: 'Ẩn khung tệp' }).click();
    await expect(toolbar).toBeHidden();
    await expect
        .poll(async () => {
            const fileBox = await files.boundingBox();
            const editorBox = await editor.boundingBox();
            return fileBox && editorBox
                ? Math.abs(fileBox.width - editorBox.width)
                : Infinity;
        })
        .toBeLessThan(3);
    await grid.getByRole('button', { name: 'Mở cây thư mục' }).first().click();
    await expect(toolbar).toBeVisible();
    await expect(splitPanes(page)).toHaveCount(2);
});

test('keeps each split chat model when opening another chat', async ({
    page,
}) => {
    await openApp(page);
    await openChatOne(page);
    const beta = page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: /^Beta/ });
    await dragAndDrop(
        page,
        beta,
        page.getByTestId('single-chat-drop-area'),
        0.95,
        0.5,
    );
    await expect(paneOf(page, 21)).toBeVisible();
    const picker = paneOf(page, 21).getByRole('button', {
        name: /Chọn AI và model/i,
    });
    await picker.click();
    await page.getByRole('tab', { name: 'ChatGPT' }).click();
    await page.getByRole('button', { name: 'GPT-5 Codex ChatGPT' }).click();
    await expect(picker).toContainText('GPT-5 Codex');
    await page.getByRole('button', { name: 'Cuộc trò chuyện mới' }).click();
    await expect(paneOf(page, 77)).toBeVisible();
    await expect(picker).toContainText('GPT-5 Codex');
    await page.reload();
    await expect(
        paneOf(page, 21).getByRole('button', { name: /Chọn AI và model/i }),
    ).toContainText('GPT-5 Codex');
});

for (const scenario of ['available', 'missing', 'saved', 'manual'] as const) {
    test(`selects an available provider safely: ${scenario}`, async ({
        page,
    }) => {
        await openApp(page, false, false, false, scenario);
        const picker = page.getByRole('button', { name: /Chọn AI và model/i });
        if (scenario === 'manual') {
            await picker.click();
            await page.getByRole('tab', { name: 'Claude' }).click();
            await page.getByRole('button', { name: 'Opus 5.5 Claude' }).click();
            await page.evaluate(() =>
                (
                    window as unknown as { __releaseChatLoad: () => void }
                ).__releaseChatLoad(),
            );
        }
        if (scenario === 'available') {
            await expect
                .poll(() =>
                    page.evaluate(() =>
                        (
                            window as unknown as {
                                __calls: { command: string }[];
                            }
                        ).__calls.some(
                            (call) => call.command === 'codex_usage_profile',
                        ),
                    ),
                )
                .toBe(true);
            await picker.click();
            await expect(
                page.getByRole('tab', { name: 'ChatGPT' }),
            ).toHaveAttribute('aria-selected', 'true');
        } else {
            await expect
                .poll(() =>
                    page.evaluate(() =>
                        (
                            window as unknown as {
                                __calls: { command: string }[];
                            }
                        ).__calls.some(
                            (call) => call.command === 'codex_usage_profile',
                        ),
                    ),
                )
                .toBe(true);
            if (scenario === 'manual')
                await expect(picker).toContainText('Opus');
            await picker.click();
            await expect(
                page.getByRole('tab', { name: 'Claude' }),
            ).toHaveAttribute('aria-selected', 'true');
        }
    });
}

test('restores each model when switching single chats', async ({ page }) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const picker = page.getByRole('button', { name: /Chọn AI và model/i });
    await picker.click();
    await page.getByRole('tab', { name: 'ChatGPT' }).click();
    await page.getByRole('button', { name: 'GPT-5 Codex ChatGPT' }).click();
    await openChat(page, 'Chat 2');
    await picker.click();
    await page.getByRole('tab', { name: 'Claude' }).click();
    await page.getByRole('button', { name: 'Opus 5.5 Claude' }).click();
    await openChat(page, 'Chat 1');
    await expect(picker).toContainText('GPT-5 Codex');
    await openChat(page, 'Chat 2');
    await expect(picker).toContainText('Opus 5.5');
});

test('persists a model selected before the conversation ID arrives', async ({
    page,
}) => {
    await openApp(page, false, false, true);
    const picker = page.getByRole('button', { name: /Chọn AI và model/i });
    await picker.click();
    await page.getByRole('tab', { name: 'ChatGPT' }).click();
    await page.getByRole('button', { name: 'GPT-5 Codex ChatGPT' }).click();
    await page.evaluate(() =>
        (
            window as unknown as { __releaseChatLoad: () => void }
        ).__releaseChatLoad(),
    );
    await expect
        .poll(() =>
            page.evaluate(() =>
                localStorage.getItem(
                    'codexis.chat.selection:["/fixture/alpha",99]',
                ),
            ),
        )
        .toContain('gpt-5-codex');
    await page.reload();
    await page.evaluate(() =>
        (
            window as unknown as { __releaseChatLoad: () => void }
        ).__releaseChatLoad(),
    );
    await expect(picker).toContainText('GPT-5 Codex');
});

test('keeps model and reasoning settings accessible in a narrow composer', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const picker = page.getByRole('button', { name: /Chọn AI và model/i });
    const toolbar = picker.locator('xpath=ancestor::div[@data-focus-input][1]');
    await toolbar.evaluate((element) => {
        element.style.width = '230px';
    });
    await expect(picker).toBeVisible();
    await toolbar.screenshot({
        path: '.agents/storage/responsive-chat-toolbar/narrow.png',
    });
    await picker.click();
    await expect(page.getByRole('tab', { name: 'ChatGPT' })).toBeVisible();
    await page.getByRole('tab', { name: 'ChatGPT' }).click();
    await page.getByRole('button', { name: 'GPT-5 Codex ChatGPT' }).click();
    await picker.click();
    await expect(page.getByRole('slider')).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/responsive-chat-toolbar/narrow-menu.png',
    });
});

test('opens the selected model favorite tab when appropriate', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const picker = page.getByRole('button', { name: /Chọn AI và model/i });
    await picker.click();
    await page.getByRole('tab', { name: 'ChatGPT' }).click();
    await page
        .getByRole('button', { name: 'Thêm GPT-5 Codex vào mục yêu thích' })
        .click();
    await page.getByRole('button', { name: 'GPT-5 Codex ChatGPT' }).click();
    await picker.click();
    await expect(page.getByRole('tab', { name: 'Yêu thích' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await page.screenshot({
        path: '.agents/storage/model-favorites/favorites.png',
    });
    await picker.click();
    await openChat(page, 'Chat 2');
    await picker.click();
    await expect(page.getByRole('tab', { name: 'Claude' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await picker.click();
    await openChat(page, 'Chat 1');
    await picker.click();
    await expect(page.getByRole('tab', { name: 'Yêu thích' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
});
