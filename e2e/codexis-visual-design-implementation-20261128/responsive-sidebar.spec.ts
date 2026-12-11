import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('codexis.onboarding.completed', 'true');

        let callbackId = 0;
        window.__TAURI_INTERNALS__ = {
            metadata: {
                currentWindow: { label: 'main' },
                currentWebview: { label: 'main' },
            },
            transformCallback: () => ++callbackId,
            unregisterCallback: () => undefined,
            convertFileSrc: (path) => path,
            invoke: async (command) => {
                if (command === 'workspace_info') {
                    return { name: 'Startup', root: '/fixture/startup' };
                }

                if (command === 'projects_list') {
                    return {
                        projects: [
                            {
                                id: 'fixture-project',
                                name: 'Fixture project',
                                folders: ['/fixture/project'],
                                env: [],
                            },
                        ],
                        selected: null,
                    };
                }

                if (command === 'auth_status') {
                    return [
                        {
                            provider: 'claude',
                            installed: true,
                            loggedIn: true,
                            account: null,
                            details: [],
                        },
                    ];
                }

                if (command === 'settings_get') {
                    return { language: 'vi', appearance: 'dark' };
                }
                if (command === 'window_is_fullscreen') return false;
                if (command === 'terminal_window_root') return null;
                if (command === 'chat_grid_get') return [];
                if (command === 'chat_list') return [];
                if (command === 'chat_load') {
                    return {
                        workspace: '/fixture/startup',
                        conversation: 17,
                        turns:
                            localStorage.getItem(
                                'codexis.test-chat-history',
                            ) === 'true'
                                ? [
                                      {
                                          id: 'fixture-turn',
                                          cli: 'claude',
                                          prompt: 'Review the workspace layout',
                                          answer:
                                              'This fixture checks the expanded conversation column. The reply stays readable while using more of the available desktop width.\n\n' +
                                              'The content should not overflow the workspace when the window is narrow, and code blocks should retain their normal wrapping behavior.',
                                          error: null,
                                          steps: null,
                                          context: null,
                                      },
                                  ]
                                : [],
                        sessions: {},
                    };
                }
                if (command === 'agent_models') return [];
                if (command === 'workspace_tree') {
                    return { paths: [], truncated: false };
                }
                if (command === 'local_changes') {
                    return { git: true, files: [] };
                }
                if (command === 'local_branches') {
                    return {
                        git: true,
                        current: 'main',
                        local: ['main'],
                        remotes: [],
                    };
                }
                if (command === 'git_log') return [];
                if (command === 'plugin:event|listen') return 1;

                return null;
            },
        };

        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    });
});

test('mobile home keeps the project sidebar behind the app rail', async ({
    page,
}) => {
    await page.setViewportSize({ width: 560, height: 900 });
    await page.goto('/');

    const rail = page.getByRole('navigation', {
        name: 'Điều hướng ứng dụng',
    });
    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    await expect(sidebar).toBeAttached();
    await expect
        .poll(async () => {
            const bounds = await sidebar.boundingBox();
            return bounds === null ? null : bounds.x + bounds.width;
        })
        .toBeLessThanOrEqual(0);
    await page.screenshot({
        path: '.agents/storage/codexis-visual-design-implementation-20261128/workspace-560-sidebar-closed-verified.png',
    });

    await rail.getByRole('button', { name: 'Dự án' }).click();
    await expect(page.locator('#home-title')).toHaveText('Dự án');
    await expect(
        page.locator('main').getByRole('button', {
            name: /Fixture project/,
        }),
    ).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/codexis-visual-design-implementation-20261128/projects-560-verified.png',
    });

    await page.getByRole('button', { name: 'Trang chủ' }).click();
    await expect(page.locator('#home-title')).toHaveText(
        'Chọn dự án để bắt đầu',
    );
    await expect
        .poll(async () => {
            const [railBounds, sidebarBounds] = await Promise.all([
                rail.boundingBox(),
                sidebar.boundingBox(),
            ]);
            return railBounds === null || sidebarBounds === null
                ? null
                : sidebarBounds.x + sidebarBounds.width <= railBounds.x + 1;
        })
        .toBe(true);
    await page.screenshot({
        path: '.agents/storage/codexis-visual-design-implementation-20261128/home-560-sidebar-closed-verified.png',
    });
});

test('desktop sidebar still opens and closes beside the app rail', async ({
    page,
}) => {
    await page.setViewportSize({ width: 985, height: 235 });
    await page.goto('/');

    const rail = page.getByRole('navigation', {
        name: 'Điều hướng ứng dụng',
    });
    const titlebar = page.getByTestId('app-titlebar');
    const workspaceFrame = page.getByTestId('workspace-frame');
    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    const workArea = workspaceFrame.locator(':scope > main');
    const projectHeader = page.getByTestId('workspace-project-header');
    const chat = page.getByRole('region', { name: 'Trò chuyện với AI' });
    const emptyChat = page.getByTestId('chat-empty-starters');
    // * The files open from "Tệp" of the titlebar strip's "+" menu (the old Files toggle of the header is gone).
    const newTab = page.getByTestId('titlebar-new-tab');
    const fileToolbar = page.getByRole('toolbar', {
        name: 'Công cụ cây thư mục',
    });

    await expect(sidebar).toBeAttached();
    await expect(titlebar).toBeVisible();
    await expect(workspaceFrame).toBeVisible();
    await expect(projectHeader).toHaveCount(0);
    await expect(fileToolbar).toBeHidden();
    await expect(emptyChat).toBeVisible();
    await expect(newTab).toBeVisible();
    await expect
        .poll(async () => {
            const [railBounds, sidebarBounds, workAreaBounds, chatBounds] =
                await Promise.all([
                    rail.boundingBox(),
                    sidebar.boundingBox(),
                    workArea.boundingBox(),
                    chat.boundingBox(),
                ]);
            return railBounds === null ||
                sidebarBounds === null ||
                workAreaBounds === null ||
                chatBounds === null
                ? null
                : {
                      sidebarAfterRail:
                          sidebarBounds.x >=
                          railBounds.x + railBounds.width - 1,
                      workAreaAfterSidebar:
                          workAreaBounds.x >=
                          sidebarBounds.x + sidebarBounds.width - 1,
                      chatAfterSidebar:
                          chatBounds.x >=
                          sidebarBounds.x + sidebarBounds.width - 1,
                      chatFillsWorkspace: chatBounds.width >= 600,
                  };
        })
        .toEqual({
            sidebarAfterRail: true,
            workAreaAfterSidebar: true,
            chatAfterSidebar: true,
            chatFillsWorkspace: true,
        });
    await page.screenshot({
        path: '.agents/storage/codexis-main-chat-layout-20261128/workspace-985x235-before-files.png',
    });
    await newTab.click();
    await page.getByTestId('titlebar-panel-files').click();
    await expect(fileToolbar).toBeVisible();
    // * The tab strip sits in the app titlebar, and the sidebar toggle is only there (not in the file tree's toolbar).
    await expect(titlebar.getByTestId('titlebar-tabs')).toBeVisible();
    await expect(
        fileToolbar.getByRole('button', { name: 'Thu gọn thanh bên' }),
    ).toHaveCount(0);
    await expect(
        sidebar.getByRole('button', { name: 'Thu gọn thanh bên' }),
    ).toHaveCount(0);
    await page.screenshot({
        path: '.agents/storage/codexis-controls-under-project-header-20261128/workspace-985x235.png',
    });

    await titlebar.getByRole('button', { name: 'Thu gọn thanh bên' }).click();
    await page.getByRole('button', { name: 'Mở thanh bên' }).last().click();

    await expect
        .poll(async () => {
            const [railBounds, sidebarBounds] = await Promise.all([
                rail.boundingBox(),
                sidebar.boundingBox(),
            ]);
            return railBounds === null || sidebarBounds === null
                ? null
                : sidebarBounds.x >= railBounds.x + railBounds.width - 1;
        })
        .toBe(true);
});

test('workspace frame wraps sidebar and main below the titlebar', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1858, height: 1041 });
    await page.goto('/');

    const titlebar = page.getByTestId('app-titlebar');
    const rail = page.getByRole('navigation', {
        name: 'Điều hướng ứng dụng',
    });
    const workspaceFrame = page.getByTestId('workspace-frame');
    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    const main = workspaceFrame.locator(':scope > main');

    await expect(workspaceFrame).toBeVisible();
    await expect(sidebar).toBeVisible();
    await expect(main).toBeVisible();

    const [titlebarBounds, railBounds, frameBounds, sidebarBounds, mainBounds] =
        await Promise.all([
            titlebar.boundingBox(),
            rail.boundingBox(),
            workspaceFrame.boundingBox(),
            sidebar.boundingBox(),
            main.boundingBox(),
        ]);

    expect(titlebarBounds).not.toBeNull();
    expect(railBounds).not.toBeNull();
    expect(frameBounds).not.toBeNull();
    expect(sidebarBounds).not.toBeNull();
    expect(mainBounds).not.toBeNull();

    if (
        titlebarBounds === null ||
        railBounds === null ||
        frameBounds === null ||
        sidebarBounds === null ||
        mainBounds === null
    ) {
        return;
    }

    expect(frameBounds.x).toBe(railBounds.x + railBounds.width);
    expect(frameBounds.y).toBe(titlebarBounds.y + titlebarBounds.height);
    expect(sidebarBounds.x).toBeGreaterThanOrEqual(frameBounds.x);
    expect(sidebarBounds.x + sidebarBounds.width).toBeLessThanOrEqual(
        mainBounds.x + 1,
    );
    expect(mainBounds.x + mainBounds.width).toBeLessThanOrEqual(
        frameBounds.x + frameBounds.width,
    );
    const titlebarBorderBottom = await titlebar.evaluate(
        (element) => getComputedStyle(element).borderBottomWidth,
    );
    const frameBorderTop = await workspaceFrame.evaluate(
        (element) => getComputedStyle(element).borderTopWidth,
    );
    expect(titlebarBorderBottom).toBe('0px');
    expect(frameBorderTop).toBe('1px');

    await page.screenshot({
        path: '.agents/storage/codexis-workspace-frame-20261128/workspace-1858-after.png',
    });
});

test('keeps sidebar toggle only in the app titlebar', async ({ page }) => {
    await page.setViewportSize({ width: 1858, height: 1041 });
    await page.goto('/');

    const titlebar = page.getByTestId('app-titlebar');
    const chatHeader = page.getByTestId('chat-panel-header');

    await titlebar.getByRole('button', { name: 'Thu gọn thanh bên' }).click();
    await expect(
        titlebar.getByRole('button', { name: 'Mở thanh bên' }),
    ).toBeVisible();
    await expect(
        chatHeader.getByRole('button', { name: 'Mở thanh bên' }),
    ).toHaveCount(0);
    await page.screenshot({
        path: '.agents/storage/codexis-header-sidebar-toggle-20261128/workspace-after.png',
    });
});

test('moves the active workspace toolbar into the app titlebar', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1858, height: 1041 });
    await page.goto('/');

    const titlebar = page.getByTestId('app-titlebar');
    const workspaceSlot = titlebar.getByTestId('titlebar-workspace-slot');
    const workspaceHeader = workspaceSlot.getByTestId('chat-panel-header');
    const localWorkspaceHeader = page.locator(
        'main [data-testid="chat-panel-header"]',
    );

    await expect(titlebar).toBeVisible();
    await expect(workspaceHeader).toBeVisible();
    await expect(localWorkspaceHeader).toHaveCount(0);
    await expect(workspaceHeader).toContainText('startup');
    await expect(workspaceHeader).toContainText('Cài đặt');
    // * A terminal opens from the titlebar strip's "+" menu now, not from a header button.
    await expect(titlebar.getByTestId('titlebar-new-tab')).toBeVisible();

    await expect
        .poll(async () => {
            const [titlebarBounds, workspaceHeaderBounds] = await Promise.all([
                titlebar.boundingBox(),
                workspaceHeader.boundingBox(),
            ]);

            return titlebarBounds === null || workspaceHeaderBounds === null
                ? null
                : {
                      headerAlignedWithTitlebar:
                          Math.abs(
                              titlebarBounds.y - workspaceHeaderBounds.y,
                          ) <= 1,
                      headerFillsTitlebar:
                          Math.abs(
                              titlebarBounds.height -
                                  workspaceHeaderBounds.height,
                          ) <= 1,
                  };
        })
        .toEqual({
            headerAlignedWithTitlebar: true,
            headerFillsTitlebar: true,
        });

    await page.screenshot({
        path: '.agents/storage/codexis-titlebar-toolbar-20261128/workspace-1858-after.png',
    });
});

test('desktop fresh projects open a chat-first workspace with tools accessible', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1858, height: 1041 });
    await page.goto('/');

    const rail = page.getByRole('navigation', {
        name: 'Điều hướng ứng dụng',
    });
    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    const titlebar = page.getByTestId('app-titlebar');
    const projectHeader = page.getByTestId('workspace-project-header');
    const chat = page.getByRole('region', { name: 'Trò chuyện với AI' });
    const emptyChat = page.getByTestId('chat-empty-starters');
    // * Files and terminals open from the titlebar strip's "+" menu (the old header toggles are gone).
    const newTab = page.getByTestId('titlebar-new-tab');
    const fileToolbar = page.getByRole('toolbar', {
        name: 'Công cụ cây thư mục',
    });
    const gitNavigation = page.getByRole('button', {
        name: 'Lịch sử và nhánh Git',
    });

    await expect(rail).toHaveCSS('border-right-width', '0px');
    await expect(sidebar).toHaveCSS('border-right-width', '1px');
    await expect(titlebar).toBeVisible();
    await expect(projectHeader).toHaveCount(0);
    await expect(emptyChat).toBeVisible();
    await expect(fileToolbar).toBeHidden();
    await expect(newTab).toBeVisible();
    await expect(gitNavigation).toBeVisible();
    await expect
        .poll(async () => (await chat.boundingBox())?.width ?? null)
        .toBeGreaterThan(1000);
    await expect
        .poll(async () => {
            const bounds = await emptyChat.boundingBox();

            return bounds?.width ?? null;
        })
        .toBe(1152);
    const composer = page.getByTestId('chat-composer');
    const composerSurface = page.getByTestId('chat-composer-surface');
    await expect
        .poll(async () => (await composer.boundingBox())?.width ?? null)
        .toBe(1120);
    await expect(composerSurface).toHaveCSS('border-top-width', '0px');
    await page.screenshot({
        path: '.agents/storage/codexis-composer-border-20261128/workspace-1858-after.png',
    });

    await emptyChat
        .getByRole('button', { name: 'Chuẩn bị dự án startup' })
        .click();
    await expect(page.locator('textarea').first()).toHaveValue(
        'Chuẩn bị dự án startup',
    );

    await newTab.click();
    await page.getByTestId('titlebar-panel-files').click();
    await expect(fileToolbar).toBeVisible();

    await gitNavigation.click();
    await expect(gitNavigation).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('Chưa có commit nào.')).toBeVisible();
});

test('desktop chat transcripts expand while remaining inside the workspace', async ({
    page,
}) => {
    await page.addInitScript(() => {
        localStorage.setItem('codexis.test-chat-history', 'true');
    });
    await page.setViewportSize({ width: 1858, height: 1041 });
    await page.goto('/');

    const chat = page.getByRole('region', { name: 'Trò chuyện với AI' });
    const transcript = page.locator('[data-chat-scroll] > div');
    const composer = page.getByTestId('chat-composer');

    await expect(chat).toBeVisible();
    await expect(page.getByText('Review the workspace layout')).toBeVisible();
    await expect
        .poll(async () => (await transcript.boundingBox())?.width ?? null)
        .toBe(1152);
    await expect
        .poll(async () => (await composer.boundingBox())?.width ?? null)
        .toBe(1152);
    await expect
        .poll(async () =>
            page.evaluate(() => document.documentElement.scrollWidth),
        )
        .toBe(1858);
    await page.screenshot({
        path: '.agents/storage/codexis-chat-width-20261128/workspace-1858-conversation-after.png',
    });
});

test('compact window keeps the focused chat and responsive workspace tabs', async ({
    page,
}) => {
    await page.setViewportSize({ width: 800, height: 520 });
    await page.goto('/');

    const titlebar = page.getByTestId('app-titlebar');
    const rail = page.getByRole('navigation', {
        name: 'Điều hướng ứng dụng',
    });
    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    const projectHeader = page.getByTestId('workspace-project-header');
    const workspaceTabs = page.getByRole('navigation', {
        name: 'Chế độ xem không gian làm việc',
    });
    const chatHeader = page.getByTestId('chat-panel-header');

    await expect(titlebar).toBeVisible();
    await expect(titlebar).toContainText('Codexis IDE');
    await expect(
        titlebar.getByRole('button', { name: 'Thu gọn thanh bên' }),
    ).toBeVisible();
    await expect(projectHeader).toHaveCount(0);
    await expect(workspaceTabs).toBeVisible();
    await expect(chatHeader).toBeVisible();
    await expect
        .poll(async () => {
            const [
                titlebarBounds,
                railBounds,
                sidebarBounds,
                tabsBounds,
                chatHeaderBounds,
            ] = await Promise.all([
                titlebar.boundingBox(),
                rail.boundingBox(),
                sidebar.boundingBox(),
                workspaceTabs.boundingBox(),
                chatHeader.boundingBox(),
            ]);

            return titlebarBounds === null ||
                railBounds === null ||
                sidebarBounds === null ||
                tabsBounds === null ||
                chatHeaderBounds === null
                ? null
                : {
                      titlebarHeight: titlebarBounds.height,
                      railStartsBelowTitlebar:
                          railBounds.y === titlebarBounds.height,
                      compactSidebarWidth: sidebarBounds.width,
                      tabsHeight: tabsBounds.height,
                      chatHeaderTop: chatHeaderBounds.y,
                      chatHeaderAlignedWithTitlebar:
                          Math.abs(titlebarBounds.y - chatHeaderBounds.y) <= 1,
                  };
        })
        .toEqual({
            titlebarHeight: 48,
            railStartsBelowTitlebar: true,
            compactSidebarWidth: 224,
            tabsHeight: 36,
            chatHeaderTop: 0,
            chatHeaderAlignedWithTitlebar: true,
        });

    await expect(
        page.getByRole('navigation', { name: 'Điều hướng ứng dụng' }),
    ).toBeVisible();
    await expect(
        workspaceTabs.getByRole('button', { name: 'Tệp' }),
    ).toBeVisible();
    await expect(
        workspaceTabs.getByRole('button', { name: 'Thay đổi' }),
    ).toBeVisible();
    await expect(
        workspaceTabs.getByRole('button', { name: 'Terminal' }),
    ).toBeVisible();
    const chat = page.getByRole('region', { name: 'Trò chuyện với AI' });
    const emptyChat = page.getByTestId('chat-empty-starters');
    await expect
        .poll(async () => {
            const bounds = await emptyChat.boundingBox();

            return bounds?.width ?? null;
        })
        .toBe(486);
    await page.screenshot({
        path: '.agents/storage/codexis-chat-width-20261128/workspace-800-after.png',
    });

    await expect
        .poll(async () => (await chat.boundingBox())?.width ?? null)
        .toBeGreaterThan(504);
    await expect
        .poll(async () =>
            page.evaluate(() => document.documentElement.scrollWidth),
        )
        .toBe(800);

    await workspaceTabs.getByRole('button', { name: 'Tệp' }).click();
    await expect(
        workspaceTabs.getByRole('button', { name: 'Tệp' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Không có tệp nào.')).toBeVisible();
    await workspaceTabs.getByRole('button', { name: 'Thay đổi' }).click();
    await expect(
        workspaceTabs.getByRole('button', { name: 'Thay đổi' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
        page.getByRole('button', { name: 'Mở thay đổi' }),
    ).toBeVisible();
    await workspaceTabs.getByRole('button', { name: 'Chat' }).click();
    await expect(page.getByTestId('chat-empty-starters')).toBeVisible();
});

test('dragging the project sidebar edge resizes and persists its width', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto('/');
    const sidebar = page.getByRole('complementary', {
        name: 'Thanh bên',
        exact: true,
    });
    const handle = page.getByRole('separator', {
        name: 'Đổi độ rộng thanh dự án',
    });
    await expect(handle).toBeVisible();

    const dragEdge = async (distance: number) => {
        const bounds = await handle.boundingBox();
        if (!bounds) throw new Error('Sidebar resize handle is not visible');
        const x = bounds.x + bounds.width / 2;
        const y = bounds.y + bounds.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + distance, y, { steps: 6 });
        await page.mouse.up();
    };

    const width = () =>
        sidebar.evaluate((element) => element.getBoundingClientRect().width);
    const initialWidth = await width();
    await dragEdge(64);
    await expect.poll(width).toBe(initialWidth + 64);
    await dragEdge(-32);
    await expect.poll(width).toBe(initialWidth + 32);
    await page.reload();
    await expect.poll(width).toBe(initialWidth + 32);
    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(width).toBe(initialWidth + 16);
});
