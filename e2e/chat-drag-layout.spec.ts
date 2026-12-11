import { expect, test } from '@playwright/test';

import type { Locator } from '@playwright/test';
import {
    dragAndDrop,
    dragOver,
    drop,
    layoutOf,
    openApp,
    openChatOne,
    paneOf,
    sidebarChat,
    splitPanes,
} from './chat-drag-fixture';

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
