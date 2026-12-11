import { expect, test } from '@playwright/test';

import {
    dragAndDrop,
    dragOver,
    drop,
    evidence,
    layoutOf,
    openApp,
    openChat,
    openChatOne,
    paneOf,
    previewLabel,
    sidebarChat,
    splitPanes,
} from './chat-drag-fixture';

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

    // * A fifth chat dropped on a pane (even on its edge) takes that pane's place.
    const replace = await dragOver(
        page,
        sidebarChat(page, 'Chat 5'),
        paneOf(page, 4),
        0.2,
        0.4,
    );

    await expect(previewLabel(page)).toHaveText('Thay thế');
    await shot('preview-replace');
    await drop(page, replace);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            1: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            5: '3,1,3,1',
        });

    // * The header of a pane dropped on the center of another: they swap places.
    const swap = await dragOver(
        page,
        paneOf(page, 1).getByTestId('chat-split-pane-header'),
        paneOf(page, 5),
        0.5,
        0.6,
    );

    await expect(previewLabel(page)).toHaveText('Đổi chỗ');
    await shot('preview-swap');
    await drop(page, swap);
    await expect
        .poll(() => layoutOf(page))
        .toEqual({
            5: '0,0,3,1',
            2: '3,0,3,1',
            3: '0,1,3,1',
            1: '3,1,3,1',
        });

    // * Moving a pane to an edge uses the same zones: chat 1 to the left edge of chat 5.
    await dragAndDrop(
        page,
        paneOf(page, 1).getByTestId('chat-split-pane-header'),
        paneOf(page, 3),
        0.5,
        0.95,
    );
    await expect
        .poll(async () => Object.keys(await layoutOf(page)).sort())
        .toEqual(['1', '2', '3', '5']);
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

    // * Leaving the split by a click opens the chat on its own; the left edge then makes the left half.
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
