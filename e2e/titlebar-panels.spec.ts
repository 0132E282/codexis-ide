import { expect, test } from '@playwright/test';

import {
    dragTo,
    layoutOf,
    openApp,
    openChat,
    openPlusMenu,
    pickPanel,
    RIGHT_PANE_CHOICES,
    shot,
    sidebarChat,
    strip,
    stripTab,
} from './titlebar-fixture';

test('a split is one group of the strip that stays, comes back as it was, takes tabs and dissolves', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    // * Two chats of one project split: their tabs sit together in one group, not as separate tabs.
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

    // * One compact tab: layout, icons, "Alpha ×2", one ×; the members are not tabs of their own.
    const groupTab = page.getByTestId('titlebar-group-tab');

    await expect(groupTab).toHaveAttribute('data-count', '2');
    await expect(groupTab).toHaveAttribute('aria-selected', 'true');
    await expect(groupTab).toContainText('Alpha ×2');
    await expect(groupTab).toHaveAttribute('title', /Nửa trái/);
    await expect(groupTab).toHaveAttribute('title', /Nửa phải/);
    await expect(groupTab.getByRole('button', { name: /Đóng/ })).toHaveCount(0);
    expect(
        await strip(page)
            .getByRole('tab')
            .evaluateAll((tabs) =>
                tabs.map((tab) => tab.getAttribute('title')),
            ),
    ).not.toContainEqual(expect.stringMatching(/Cuộc trò chuyện: Chat [12]/));
    expect(
        (await groupTab.boundingBox())?.width ?? Infinity,
    ).toBeLessThanOrEqual(220);
    await shot(page, testInfo.project.name, 'group-shown');

    const layout = await layoutOf(page);

    // * Away to another chat: the group stays in the strip, not selected.
    await openChat(page, 'Chat 3');
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(groupTab).toHaveAttribute('aria-selected', 'false');
    await expect(groupTab).toHaveAttribute('data-count', '2');
    await shot(page, testInfo.project.name, 'group-kept');

    // * Back by the group: the same tiles.
    await groupTab.click();
    await expect(page.getByTestId('chat-split')).toBeVisible();
    await expect.poll(() => layoutOf(page)).toEqual(layout);
    await expect(groupTab).toHaveAttribute('aria-selected', 'true');

    // * A terminal tab dropped on the group joins the split.
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 1')).toBeVisible();
    await dragTo(page, stripTab(page, 'Terminal 1'), groupTab, 0.5, 0.5);
    await expect(page.getByTestId('chat-split')).toBeVisible();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(3);
    await expect(groupTab).toHaveAttribute('data-count', '3');
    await expect(stripTab(page, 'Terminal 1')).toHaveCount(0);

    // * The members are listed from the group's chevron; Enter on the shown group opens the same list.
    await groupTab.getByTestId('titlebar-group-members').click();
    await expect(page.getByTestId('titlebar-group-member')).toHaveCount(3);
    await shot(page, testInfo.project.name, 'group-members');
    // * × of a member takes it out of the group: it is a tab of its own again.
    await page.getByRole('button', { name: 'Bỏ Terminal 1 khỏi nhóm' }).click();
    await expect(groupTab).toHaveAttribute('data-count', '2');
    await expect(stripTab(page, 'Terminal 1')).toBeVisible();
    await page.keyboard.press('Escape');
    await groupTab.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('titlebar-group-member')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await shot(page, testInfo.project.name, 'group-compact');

    // * The group's × ends the split; the chats stay in the sidebar and come back as plain tabs.
    await groupTab.getByRole('button', { name: 'Bỏ chia màn hình' }).click();
    await expect(groupTab).toHaveCount(0);
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(0);
    await expect(sidebarChat(page, 'Chat 2')).toBeVisible();
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(1);
});

test('the code side is closed until asked for, in the single chat and in the split, and the choice is kept', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    const tree = page.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    const openFiles = async () => {
        await openPlusMenu(page);
        await page.getByTestId('titlebar-panel-files').click();
    };

    // * A chat opens on its own, full width: no tree.
    await expect(tree).toBeHidden();
    await openFiles();
    await expect(tree).toBeVisible();

    // * Another chat and back: the files stay as the person left them.
    await openChat(page, 'Chat 2');
    await expect(tree).toBeVisible();
    await openChat(page, 'Chat 1');
    await expect(tree).toBeVisible();
    await openFiles();
    await expect(tree).toBeHidden();

    // * A split opens with no tree either; "Tệp" shows it, and the group keeps that.
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

    const splitTree = page
        .getByTestId('chat-grid')
        .getByRole('toolbar', { name: 'Công cụ cây thư mục' });

    await expect(splitTree).toBeHidden();
    // * Every pane header names its project first.
    await expect(
        page.getByTestId('chat-split-pane-title').first(),
    ).toContainText('Alpha');
    await shot(page, testInfo.project.name, 'split-no-tree');
    await openFiles();
    await expect(splitTree).toBeVisible();
    await openChat(page, 'Chat 3');
    await page.getByTestId('titlebar-group-tab').click();
    await expect(splitTree).toBeVisible();
});

for (const mode of ['single', 'grid', 'grid of two projects'] as const) {
    test(`every "Mở ở khung phải" item opens its panel (${mode})`, async ({
        page,
    }) => {
        await openApp(page, 1600, mode === 'grid of two projects');
        await openChat(page, 'Chat 1');

        if (mode !== 'single') {
            await dragTo(
                page,
                mode === 'grid'
                    ? sidebarChat(page, 'Chat 2')
                    : page
                          .locator('aside[aria-label="Thanh bên"]')
                          .getByRole('button', { name: /^Beta/ }),
                page.getByTestId('single-chat-drop-area'),
                0.92,
                0.5,
            );
            await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

            if (mode === 'grid of two projects') {
                await expect(
                    page.getByTestId('chat-split-pane-title').last(),
                ).toContainText('Beta');
            }
        }

        const scope =
            mode !== 'single'
                ? page.getByTestId('chat-grid')
                : page.getByTestId('single-chat-drop-area');
        const tree = scope.getByRole('toolbar', {
            name: 'Công cụ cây thư mục',
        });

        // * Tệp: the file tree beside the chat.
        await expect(tree).toBeHidden();
        await pickPanel(page, 'files');
        await expect(tree).toBeVisible();

        // * Thay đổi: the Changes view of the project.
        await pickPanel(page, 'changes');
        await expect(
            scope.getByRole('group', { name: 'Lọc tệp theo trạng thái' }),
        ).toBeVisible();

        // * The panels of the right pane: each is added as a tab and shown.
        const pane = page.getByTestId('right-pane');

        for (const [id, name] of RIGHT_PANE_CHOICES) {
            await pickPanel(page, id);
            await expect(pane).toBeVisible();
            expect((await pane.boundingBox())?.width ?? 0).toBeGreaterThan(100);
            await expect(pane.getByRole('tab', { name })).toHaveAttribute(
                'aria-selected',
                'true',
            );
        }

        // * Kết nối điện thoại: the phone dialog.
        await pickPanel(page, 'mobile');
        await expect(
            page.getByRole('dialog', { name: 'Kết nối điện thoại' }),
            // * The dialog is a lazy chunk: its first load can take longer under parallel runs.
        ).toBeVisible({ timeout: 15_000 });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        // * Hỏi nhanh: the side chat (it lives beside the single chat's files).
        await pickPanel(page, 'side_chat');
        await expect(
            page.getByRole('complementary', { name: 'Hỏi nhanh' }),
        ).toBeVisible();
    });
}
