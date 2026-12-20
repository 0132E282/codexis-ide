import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// * Dragging chats and projects onto the main area tiles the screen as macOS does; the backend is stubbed and keeps the saved split in localStorage, so a reload reads it back.
const EVIDENCE = '.agents/storage/drag-split';

async function openApp(page: Page) {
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

/** A screenshot once the preview has finished moving to its tile (150 ms). */
async function evidence(page: Page, project: string, name: string) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${EVIDENCE}/${project}-${name}.png` });
}

const previewLabel = (page: Page) => page.getByTestId('split-drop-label');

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

test('halves, three columns, top/bottom, corners and 2 × 2 by dragging chats', async ({
    page,
}, testInfo) => {
    const shot = (name: string) => evidence(page, testInfo.project.name, name);

    await openApp(page);
    await openChatOne(page);

    const single = page.getByTestId('single-chat-drop-area');
    // * Right edge of the single chat: the right half, with a live preview.
    const toRight = await dragOver(
        page,
        sidebarChat(page, 'Chat 2'),
        single,
        0.92,
        0.5,
    );

    await expect(page.getByTestId('split-drop-overlay')).toBeVisible();
    await expect(page.getByTestId('split-drop-overlay')).toContainText(
        'Thả để chia màn hình',
    );
    await expect(previewLabel(page)).toHaveText('Nửa phải');
    await expect(page.getByTestId('split-drop-preview')).toHaveAttribute(
        'data-tile',
        '3,0,3,2',
    );
    await shot('preview-right-half');
    await drop(page, toRight);

    await expect(page.getByTestId('split-drop-overlay')).toHaveCount(0);
    await expect(splitPanes(page)).toHaveCount(2);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 1: '0,0,3,2', 2: '3,0,3,2' });
    await shot('layout-2-columns');

    // * The far right of a two-column screen makes three columns.
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 3'),
        paneOf(page, 2),
        0.95,
        0.5,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            1: '0,0,2,2',
            2: '2,0,2,2',
            3: '4,0,2,2',
        });
    await shot('layout-3-columns');

    // * X takes a chat out of the split; the others share the room evenly again.
    await paneOf(page, 3)
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 1: '0,0,3,2', 2: '3,0,3,2' });

    // * The bottom edge of the left half: one half and two quarters.
    const toBottom = await dragOver(
        page,
        sidebarChat(page, 'Chat 3'),
        paneOf(page, 1),
        0.5,
        0.92,
    );

    await expect(previewLabel(page)).toHaveText('Góc dưới trái');
    await shot('preview-bottom-left-quarter');
    await drop(page, toBottom);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            1: '0,0,3,1',
            2: '3,0,3,2',
            3: '0,1,3,1',
        });
    await shot('layout-half-and-quarters');

    // * The bottom-right corner of the right half: 2 × 2.
    const toCorner = await dragOver(
        page,
        sidebarChat(page, 'Chat 4'),
        paneOf(page, 2),
        0.95,
        0.95,
    );

    await expect(previewLabel(page)).toHaveText('Góc dưới phải');
    await shot('preview-bottom-right-corner');
    await drop(page, toCorner);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            1: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            4: '3,1,3,1',
        });
    await shot('layout-2x2');
});

test('center swap, a fifth chat, Option/Alt and reordering by the pane header', async ({
    page,
}, testInfo) => {
    const shot = (name: string) => evidence(page, testInfo.project.name, name);

    await openApp(page);
    await openChatOne(page);

    // * Option/Alt skips tiling: the chats join an even grid (2 columns, 3 columns, 2 × 2).
    for (const title of ['Chat 2', 'Chat 3', 'Chat 4']) {
        const area = (await splitPanes(page).count())
            ? page.getByTestId('chat-split')
            : page.getByTestId('single-chat-drop-area');
        const point = await dragOver(
            page,
            sidebarChat(page, title),
            area,
            0.1,
            0.1,
            true,
        );

        await expect(previewLabel(page)).toHaveText('Thêm vào lưới đều');

        if (title === 'Chat 4') {
            await shot('preview-alt-append');
        }

        await drop(page, point);
        await expect(splitPanes(page)).toHaveCount(Number(title.slice(-1)));
    }
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            1: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            4: '3,1,3,1',
        });

    // * A fifth chat with Option/Alt has no room: refused with a toast, nothing changes.
    const full = await dragOver(
        page,
        sidebarChat(page, 'Chat 5'),
        page.getByTestId('chat-split'),
        0.5,
        0.5,
        true,
    );

    await expect(previewLabel(page)).toHaveText(
        'Màn hình chia có tối đa 4 khung chat',
    );
    await shot('preview-fifth-refused');
    await drop(page, full);
    await expect(
        page.getByText('Màn hình chia có tối đa 4 khung chat'),
    ).toBeVisible();
    await expect(splitPanes(page)).toHaveCount(4);

    // * A fifth chat dropped on a pane is refused too: no existing pane is evicted.
    const fullWithoutModifier = await dragOver(
        page,
        sidebarChat(page, 'Chat 5'),
        paneOf(page, 4),
        0.2,
        0.4,
    );

    await expect(previewLabel(page)).toHaveText(
        'Màn hình chia có tối đa 4 khung chat',
    );
    await shot('preview-full-without-modifier');
    await drop(page, fullWithoutModifier);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            1: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            4: '3,1,3,1',
        });

    // * The header of a pane dropped on the center of another: they swap places.
    const swap = await dragOver(
        page,
        paneOf(page, 1).getByTestId('chat-split-pane-header'),
        paneOf(page, 4),
        0.5,
        0.6,
    );

    await expect(previewLabel(page)).toHaveText('Đổi chỗ');
    await shot('preview-swap');
    await drop(page, swap);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            4: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            1: '3,1,3,1',
        });

    // * Moving a pane to an edge uses the same zones.
    await dragAndDrop(
        page,
        paneOf(page, 1).getByTestId('chat-split-pane-header'),
        paneOf(page, 3),
        0.5,
        0.95,
    );
    await expect
        .poll(async () => Object.keys(await layoutOf(page)).sort())
        .toEqual(['1', '2', '3', '4']);
    await shot('layout-after-reorder');

    // * Closing panes one by one: the last one left is the normal single chat.
    for (const remaining of [3, 2]) {
        await splitPanes(page)
            .first()
            .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
            .click();
        await expect(splitPanes(page)).toHaveCount(remaining);
    }
    await splitPanes(page)
        .first()
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
    await shot('layout-1-pane');
});

test('top and left halves, the menu item, a project drop and a restart', async ({
    page,
}, testInfo) => {
    const shot = (name: string) => evidence(page, testInfo.project.name, name);

    await openApp(page);
    await openChatOne(page);

    // * The top edge of the single chat: two rows.
    const toTop = await dragOver(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.5,
        0.05,
    );

    await expect(previewLabel(page)).toHaveText('Nửa trên');
    await shot('preview-top-half');
    await drop(page, toTop);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 2: '0,0,6,1', 1: '0,1,6,1' });
    await shot('layout-2-rows');

    // * Open a standalone tab, then build a second group without replacing the first.
    await page.keyboard.press('ControlOrMeta+t');
    await openChat(page, 'Chat 3');
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await dragAndDrop(
        page,
        sidebarChat(page, 'Chat 4'),
        page.getByTestId('single-chat-drop-area'),
        0.05,
        0.5,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 4: '0,0,3,2', 3: '3,0,3,2' });

    // * Keyboard and menu: "Mở trong màn hình chia" adds the chat to an even split.
    const chatFive = page.locator('aside[aria-label="Thanh bên"] li').filter({
        has: page.getByRole('button', { name: 'Chat 5', exact: true }),
    });

    await chatFive.hover();
    await chatFive.getByRole('button', { name: 'Thao tác khác' }).click();
    await page
        .getByRole('menuitem', { name: 'Mở trong màn hình chia' })
        .click();
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            4: '0,0,2,2',
            3: '2,0,2,2',
            5: '4,0,2,2',
        });

    // * A project brings its latest chat: on the bottom edge of the right half it takes the bottom-right quarter.
    await paneOf(page, 5)
        .getByRole('button', { name: 'Đóng khỏi màn hình chia' })
        .click();
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 4: '0,0,3,2', 3: '3,0,3,2' });
    await dragAndDrop(
        page,
        page
            .locator('aside[aria-label="Thanh bên"]')
            .getByRole('button', { name: /^Beta/ }),
        paneOf(page, 3),
        0.5,
        0.95,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            4: '0,0,3,2',
            3: '3,0,3,1',
            21: '3,1,3,1',
        });
    await expect(paneOf(page, 21)).toContainText('Beta');
    await shot('layout-project-drop');

    // * The split and its shape survive a restart.
    const before = await layoutOf(page);

    await page.reload();
    await expect(splitPanes(page)).toHaveCount(3);
    await expect.poll(() => layoutOf(page)).toEqual(before);
});

test('every pane header has the session rail toggle and VS Code for its own chat', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChatOne(page);
    // * Chat 2 of alpha on the left, Beta's latest chat on the right: the panes belong to different projects.
    await dragAndDrop(
        page,
        page
            .locator('aside[aria-label="Thanh bên"]')
            .getByRole('button', { name: /^Beta/ }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 1: '0,0,3,2', 21: '3,0,3,2' });

    const left = paneOf(page, 1).getByTestId('chat-split-pane-header');
    const right = paneOf(page, 21).getByTestId('chat-split-pane-header');
    const toggleOf = (header: Locator) => header.locator('[data-rail-toggle]');
    const rail = page.getByRole('dialog', { name: 'Thanh phiên' });

    for (const header of [left, right]) {
        await expect(toggleOf(header)).toHaveCount(1);
        await expect(toggleOf(header)).toHaveAttribute(
            'aria-expanded',
            'false',
        );
        await expect(
            header.getByRole('button', { name: 'Mở trong VS Code' }),
        ).toHaveCount(1);
    }

    await page.screenshot({
        path: `.agents/storage/grid-header-actions/${testInfo.project.name}-two-pane-headers.png`,
    });

    // * VS Code opens the project of the pane it was pressed in.
    const vscodePaths = () =>
        page.evaluate(() =>
            (
                window as unknown as {
                    __calls: {
                        command: string;
                        args: Record<string, unknown>;
                    }[];
                }
            ).__calls
                .filter((call) => call.command === 'open_in_vscode')
                .map((call) => call.args.root),
        );

    await left.getByRole('button', { name: 'Mở trong VS Code' }).click();
    await expect.poll(vscodePaths).toEqual(['/fixture/alpha']);
    await right.getByRole('button', { name: 'Mở trong VS Code' }).click();
    await expect.poll(vscodePaths).toEqual(['/fixture/alpha', '/fixture/beta']);

    // * The left toggle opens the rail in the left pane; only that toggle is pressed.
    await toggleOf(left).click();
    await expect(rail).toHaveCount(1);
    await expect(paneOf(page, 1).getByRole('dialog')).toHaveCount(1);
    await expect(toggleOf(left)).toHaveAttribute('aria-expanded', 'true');
    await expect(toggleOf(right)).toHaveAttribute('aria-expanded', 'false');

    // * The right toggle moves the one rail to the right pane instead of closing it.
    await toggleOf(right).click();
    await expect(rail).toHaveCount(1);
    await expect(paneOf(page, 21).getByRole('dialog')).toHaveCount(1);
    await expect(toggleOf(left)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggleOf(right)).toHaveAttribute('aria-expanded', 'true');

    // * The toggle of the pane that shows the rail closes it.
    await toggleOf(right).click();
    await expect(rail).toHaveCount(0);
    await expect(toggleOf(right)).toHaveAttribute('aria-expanded', 'false');
});

test('the dividers between the panes resize them, by mouse and keys, and drops follow the resized panes', async ({
    page,
}) => {
    // * A 2 × 2 split of Alpha's chats 1–4, saved before the app starts.
    await page.addInitScript(() => {
        if (localStorage.getItem('codexis.test-grid') !== null) {
            return;
        }

        const quarter = (
            conversation: number,
            column: number,
            row: number,
        ) => ({
            root: '/fixture/alpha',
            conversation,
            tile: { column, row, columnSpan: 3, rowSpan: 1 },
        });

        localStorage.setItem(
            'codexis.test-grid',
            JSON.stringify([
                quarter(1, 0, 0),
                quarter(2, 3, 0),
                quarter(3, 0, 1),
                quarter(4, 3, 1),
            ]),
        );
    });
    await openApp(page);
    await expect(splitPanes(page)).toHaveCount(4);

    const columnsBar = page.locator('[data-split-gutter][data-axis="x"]');
    const rowsBar = page.locator('[data-split-gutter][data-axis="y"]');
    const sizeOf = async (conversation: number) => {
        const box = await paneOf(page, conversation).boundingBox();

        return {
            width: Math.round(box?.width ?? 0),
            height: Math.round(box?.height ?? 0),
        };
    };
    const dragBar = async (bar: Locator, dx: number, dy: number) => {
        const box = await bar.boundingBox();

        if (box === null) {
            throw new Error('the divider is not on screen');
        }

        // * Held a quarter along, away from where the two dividers cross.
        const x = box.x + box.width * (dx === 0 ? 0.25 : 0.5);
        const y = box.y + box.height * (dx === 0 ? 0.5 : 0.25);

        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
        await page.mouse.move(x + dx, y + dy, { steps: 4 });
        // * A divider is not a pane handle: no drop layer while it moves.
        await expect(page.getByTestId('split-drop-overlay')).toHaveCount(0);
        await page.mouse.up();
    };

    // * A double click on the column divider, a quarter down (away from the crossing).
    const resetBars = async () => {
        const box = await columnsBar.boundingBox();

        if (box === null) {
            throw new Error('the divider is not on screen');
        }

        await page.mouse.dblclick(
            box.x + box.width / 2,
            box.y + box.height * 0.25,
        );
    };

    // * One divider between the columns, one between the rows.
    await expect(columnsBar).toHaveCount(1);
    await expect(rowsBar).toHaveCount(1);
    await expect(columnsBar).toHaveAttribute('role', 'separator');
    await expect(columnsBar).toHaveAttribute('aria-orientation', 'vertical');
    await expect(rowsBar).toHaveAttribute('aria-orientation', 'horizontal');
    await expect(columnsBar).toHaveAttribute('aria-valuenow', '50');

    // * Every chat has finished loading (its composer tools are there) before anything is measured.
    for (const conversation of [1, 2, 3, 4]) {
        await expect(
            paneOf(page, conversation).getByText('Agent team'),
        ).toBeVisible();
    }

    const even = await sizeOf(1);

    expect(Math.abs(even.width - (await sizeOf(2)).width)).toBeLessThanOrEqual(
        1,
    );

    // * The column divider: the left panes get wider, the right ones narrower, by the distance moved.
    await dragBar(columnsBar, 400, 0);
    await expect
        .poll(async () => (await sizeOf(1)).width - even.width)
        .toBeGreaterThanOrEqual(398);
    expect((await sizeOf(1)).width - even.width).toBeLessThanOrEqual(402);
    expect((await sizeOf(3)).width).toBe((await sizeOf(1)).width);
    expect(even.width - (await sizeOf(2)).width).toBeGreaterThanOrEqual(398);

    // * The row divider: the top panes get taller.
    await dragBar(rowsBar, 0, 100);
    await expect
        .poll(async () => (await sizeOf(1)).height - even.height)
        .toBeGreaterThanOrEqual(98);
    expect(even.height - (await sizeOf(3)).height).toBeGreaterThanOrEqual(98);

    // * Never past the least pane size, however far it is dragged (to the window edge, then near the sidebar).
    await dragBar(columnsBar, 250, 0);
    await expect
        .poll(async () => (await sizeOf(2)).width)
        .toBeGreaterThanOrEqual(159);
    await dragBar(columnsBar, -1100, 0);
    await expect
        .poll(async () => (await sizeOf(1)).width)
        .toBeGreaterThanOrEqual(159);
    // * A double click lays the tracks out evenly again; then the left panes are made wide once more.
    await resetBars();
    await expect(columnsBar).toHaveAttribute('aria-valuenow', '50');
    await dragBar(columnsBar, 400, 0);
    const wide = (await sizeOf(1)).width;

    // * The keys move it 2% a press.
    const before = Number(await columnsBar.getAttribute('aria-valuenow'));

    await columnsBar.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(columnsBar).toHaveAttribute(
        'aria-valuenow',
        String(before - 2),
    );
    await page.keyboard.press('ArrowRight');
    await expect(columnsBar).toHaveAttribute('aria-valuenow', String(before));
    expect(Math.abs((await sizeOf(1)).width - wide)).toBeLessThanOrEqual(2);

    // * A chat dropped on the middle of the wide left pane, past the middle of the area, lands on that pane, not the one the even grid has there.
    const point = await dragOver(
        page,
        sidebarChat(page, 'Chat 5'),
        paneOf(page, 1),
        0.65,
        0.5,
    );

    await expect(page.getByTestId('split-drop-preview')).toHaveAttribute(
        'data-tile',
        '0,0,3,1',
    );
    await drop(page, point);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            5: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            4: '3,1,3,1',
        });
    // * Same tiling: the sizes stay.
    expect(Math.abs((await sizeOf(5)).width - wide)).toBeLessThanOrEqual(2);

    // * A double click lays the tracks out evenly again.
    await resetBars();
    await expect(columnsBar).toHaveAttribute('aria-valuenow', '50');
    await expect(rowsBar).toHaveAttribute('aria-valuenow', '50');
    await expect
        .poll(async () =>
            Math.abs((await sizeOf(5)).width - (await sizeOf(2)).width),
        )
        .toBeLessThanOrEqual(1);
});

test('the file tree opens and closes for every pane of the split at once', async ({
    page,
}) => {
    await openApp(page);
    await openChatOne(page);
    // * Alpha's chat and Beta's latest chat: panes of two projects.
    await dragAndDrop(
        page,
        page
            .locator('aside[aria-label="Thanh bên"]')
            .getByRole('button', { name: /^Beta/ }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 1: '0,0,3,2', 21: '3,0,3,2' });

    const tree = page
        .getByTestId('chat-grid')
        .getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    const toggleFiles = async () => {
        await page.getByTestId('titlebar-new-tab').click();
        await page.getByTestId('titlebar-panel-files').click();
    };
    // * A press in the body of a pane picks its chat.
    const pick = (conversation: number) =>
        paneOf(page, conversation).click({ position: { x: 40, y: 160 } });

    await expect(tree).toBeHidden();
    await pick(1);
    await toggleFiles();
    await expect(tree).toBeVisible();

    // * Open stays open on the other project's pane, and back.
    await pick(21);
    await expect(tree).toBeVisible();
    await pick(1);
    await expect(tree).toBeVisible();

    // * Closed stays closed on either pane.
    await toggleFiles();
    await expect(tree).toBeHidden();
    await pick(21);
    await expect(tree).toBeHidden();
    await pick(1);
    await expect(tree).toBeHidden();

    // * Opened from the other pane, it is open for the first too.
    await pick(21);
    await toggleFiles();
    await expect(tree).toBeVisible();
    await pick(1);
    await expect(tree).toBeVisible();
});

test('the bar between the files and the chats resizes the files live, by mouse and keys', async ({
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
    await expect(splitPanes(page)).toHaveCount(2);
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    await page.getByTestId('chat-grid').getByText('README.md').first().click();

    const files = page
        .getByTestId('chat-grid')
        .getByRole('complementary', { name: 'Tệp' });
    const handle = page.getByRole('separator', {
        name: 'Đổi độ rộng các khung chat',
    });
    const widthOf = async () =>
        Math.round((await files.boundingBox())?.width ?? 0);

    await expect(handle).toBeVisible();

    const start = await widthOf();
    const bar = await handle.boundingBox();

    if (bar === null) {
        throw new Error('the resize bar is not on screen');
    }

    // * The bar sits on the edge that faces the chats: moving away from the chats narrows the files (the room toward them is capped so the chats keep their width).
    const box = await files.boundingBox();
    const towardChats =
        box !== null && bar.x + bar.width / 2 > box.x + box.width / 2 ? 1 : -1;
    const x = bar.x + bar.width / 2;
    const y = bar.y + bar.height / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - towardChats * 60, y, { steps: 4 });
    await page.mouse.move(x - towardChats * 120, y, { steps: 4 });
    // * Mid-drag the column and the bar's value already follow the pointer.
    await expect.poll(widthOf).toBe(start - 120);
    await expect(handle).toHaveAttribute('aria-valuenow', String(start - 120));
    await page.mouse.up();

    await expect.poll(widthOf).toBe(start - 120);
    await expect(handle).toHaveAttribute('aria-valuenow', String(start - 120));
    await expect
        .poll(() =>
            page.evaluate(() => localStorage.getItem('ide.width.grid-files')),
        )
        .toBe(String(start - 120));

    // * The keys still resize it, 16px a press (here toward the chats: wider).
    await handle.focus();
    await page.keyboard.press(towardChats > 0 ? 'ArrowRight' : 'ArrowLeft');
    await expect.poll(widthOf).toBe(start - 104);
    await expect(handle).toHaveAttribute('aria-valuenow', String(start - 104));
});

test('the tab strip sits in the titlebar and the tree has no sidebar toggle', async ({
    page,
}, testInfo) => {
    const pageErrors: string[] = [];

    page.on('pageerror', (error) =>
        pageErrors.push(error.stack ?? error.message),
    );
    await openApp(page);
    await openChatOne(page);

    const titlebar = page.getByTestId('app-titlebar');
    const chatTab = titlebar.getByRole('tab', { name: 'Alpha – Claude' });

    // * The open chat is a tab of the strip, in place of the old project name.
    await expect(chatTab).toHaveAttribute('aria-selected', 'true');
    await expect(chatTab).toHaveAttribute('title', /Chat 1/);
    await expect(titlebar.getByTestId('workspace-project-header')).toHaveCount(
        0,
    );

    // * "Tệp" of the "+" menu shows the files beside the chat.
    await titlebar.getByRole('button', { name: 'Thẻ mới' }).click();
    await page.getByTestId('titlebar-panel-files').click();

    // * The branch and the folder sit in the file tree's toolbar, next to its tools; the sidebar toggle is only in the titlebar.
    const treeToolbar = page.getByRole('toolbar', {
        name: 'Công cụ cây thư mục',
    });

    await expect(treeToolbar.getByTestId('tree-project-path')).toHaveText(
        '/fixture/alpha',
    );
    await expect(treeToolbar.getByTestId('tree-project-path')).toHaveAttribute(
        'title',
        '/fixture/alpha',
    );
    await expect(
        treeToolbar.getByRole('button', { name: /thanh bên/ }),
    ).toHaveCount(0);
    await expect(
        titlebar.getByRole('button', { name: /thanh bên/ }),
    ).toHaveCount(1);
    // * The branch switcher still opens, now from the tree's toolbar.
    await treeToolbar
        .getByRole('button', { name: 'Nhánh và worktree' })
        .click();
    await expect(page.getByRole('dialog')).toContainText('main');
    await page.keyboard.press('Escape');
    await page.screenshot({
        path: `${EVIDENCE}/${testInfo.project.name}-titlebar-tab-strip.png`,
    });

    // * Narrow: the folder gives way first, the branch stays.
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.waitForTimeout(300);
    expect(pageErrors).toEqual([]);
    await expect(
        treeToolbar.getByRole('button', { name: 'Nhánh và worktree' }),
    ).toBeVisible();
    await expect(chatTab).toBeVisible();
});

test('the open project dropped on its only chat splits off a new chat', async ({
    page,
}) => {
    await openApp(page);

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    await sidebar.getByText('Beta', { exact: true }).click();
    await openChat(page, 'Beta latest');
    // * Its latest chat is the one on screen, so the project brings a new chat (the stub answers 77).
    await dragAndDrop(
        page,
        sidebar.getByText('Beta', { exact: true }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 21: '0,0,3,2', 77: '3,0,3,2' });
});

test('a project dropped on the start screen opens its latest chat', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Trang chủ' }).click();

    const home = page.getByTestId('home-drop-area');

    await expect(home).toBeVisible();

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    const point = await dragOver(
        page,
        sidebar.getByText('Beta', { exact: true }),
        home,
        0.5,
        0.5,
    );

    await expect(previewLabel(page)).toHaveText('Thả để mở');
    await evidence(page, testInfo.project.name, 'preview-home-drop');
    await drop(page, point);
    await expect(sidebarChat(page, 'Beta latest')).toHaveAttribute(
        'aria-current',
        'true',
    );
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
});

test('the empty start screen opens a dropped project alone at any edge, corner or center', async ({
    page,
}, testInfo) => {
    await openApp(page);
    // * A chat is open first, so a hidden chat waits behind the start screen: it must not be split with the drop.
    await openChatOne(page);

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    for (const [name, x, y] of [
        ['right-edge', 0.95, 0.5],
        ['corner', 0.95, 0.95],
        ['center', 0.5, 0.5],
    ] as const) {
        await page.getByRole('button', { name: 'Trang chủ' }).click();

        const home = page.getByTestId('home-drop-area');

        await expect(home).toBeVisible();

        const point = await dragOver(
            page,
            sidebar.getByText('Beta', { exact: true }),
            home,
            x,
            y,
        );

        await expect(previewLabel(page)).toHaveText('Thả để mở');
        await expect(page.getByTestId('split-drop-preview')).toHaveAttribute(
            'data-tile',
            '0,0,6,2',
        );
        await evidence(page, testInfo.project.name, `home-drop-${name}`);
        await drop(page, point);
        await expect(sidebarChat(page, 'Beta latest')).toHaveAttribute(
            'aria-current',
            'true',
        );
        await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
        await expect(page.getByTestId('chat-split')).toBeHidden();
        await expect(splitPanes(page)).toHaveCount(0);
    }
});

test('a new empty chat is a pane: a project on its right edge splits it, the chat kept on the left', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChatOne(page);

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    // * "Cuộc trò chuyện mới": nothing said yet, but it is open (with its tab) and splits like any chat.
    await sidebar.getByRole('button', { name: 'Cuộc trò chuyện mới' }).click();

    const single = page.getByTestId('single-chat-drop-area');
    const point = await dragOver(
        page,
        sidebar.getByText('Beta', { exact: true }),
        single,
        0.92,
        0.5,
    );

    await expect(previewLabel(page)).toHaveText('Nửa phải');
    await expect(page.getByTestId('split-drop-preview')).toHaveAttribute(
        'data-tile',
        '3,0,3,2',
    );
    await evidence(page, testInfo.project.name, 'new-chat-split-preview');
    await drop(page, point);
    // * The new chat is saved (the stub answers 77) and stays on the left; Beta brings its latest chat.
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 77: '0,0,3,2', 21: '3,0,3,2' });
    await evidence(page, testInfo.project.name, 'new-chat-split');
});
