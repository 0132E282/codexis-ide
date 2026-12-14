import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// * The chat header sits in the app titlebar (`titlebar-workspace-slot`); its buttons must still act there. Terminals, files and the panels open from the titlebar strip's "+" menu, which took over the old Terminal and Files toggles and the panels menu.
async function openWorkspace(page: Page) {
    await page.addInitScript(() => {
        localStorage.setItem('codexis.onboarding.completed', 'true');
        localStorage.setItem('codexis.language', 'en');

        const calls: string[] = [];
        let callbackId = 0;
        const answers: Record<string, unknown> = {
            auth_status: [
                {
                    provider: 'claude',
                    installed: true,
                    loggedIn: true,
                    account: null,
                    details: [],
                },
            ],
            settings_get: {
                language: 'en',
                appearance: 'dark',
                codeColors: 'auto',
                voiceEngine: 'system',
                voiceRate: 100,
                plansDir: 'docs/plans',
                storageWarnings: true,
                storageWarnMultiplier: 1,
                terminalFontSize: 12,
            },
            workspace_info: { name: 'Startup', root: '/fixture/startup' },
            projects_list: { projects: [], selected: null },
            window_is_fullscreen: false,
            workspace_tree: { paths: ['example.txt'], truncated: false },
            workspace_read: { content: 'const example = 1;', hash: 'fixture' },
            local_changes: { git: true, files: [] },
            local_branches: {
                git: true,
                current: 'main',
                local: ['main'],
                remotes: [],
            },
            chat_grid_get: [],
            chat_list: [],
            agent_models: [],
            plan_docs_list: {
                root: '/fixture/startup',
                plans: [],
                skipped: 0,
                truncated: false,
            },
            background_list: { tasks: [] },
            'plugin:event|listen': 1,
            'plugin:event|unlisten': true,
        };

        Object.assign(window, { __calls: calls });
        window.__TAURI_INTERNALS__ = {
            metadata: {
                currentWindow: { label: 'main' },
                currentWebview: { label: 'main' },
            },
            transformCallback: () => ++callbackId,
            unregisterCallback: () => undefined,
            convertFileSrc: (path: string) => path,
            invoke: async (command: string) => {
                calls.push(command);

                return command in answers ? answers[command] : null;
            },
        };
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    });
    await page.goto('/');

    return page.getByTestId('titlebar-workspace-slot');
}

test('the chat header buttons act from the titlebar', async ({ page }) => {
    const pageErrors: string[] = [];

    page.on('pageerror', (error) => pageErrors.push(error.message));

    const header = await openWorkspace(page);

    // * The old Terminal and Files toggles are gone from the header: the "+" menu covers them.
    await expect(
        header.getByRole('button', { name: 'Terminal', exact: true }),
    ).toHaveCount(0);
    await expect(header.getByRole('button', { name: /files$/ })).toHaveCount(0);

    await page.getByTestId('titlebar-new-tab').click();
    await page.getByRole('menuitem', { name: /^Terminal/ }).click();
    await expect(
        page.getByRole('tab', { name: 'Terminal 1', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('terminal-tab-view')).toBeVisible();

    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    await expect(
        page.getByRole('toolbar', { name: 'File tree tools' }),
    ).toBeVisible();

    await header.getByRole('button', { name: 'Open in VS Code' }).click();
    await expect
        .poll(() =>
            page.evaluate(() =>
                (window as unknown as { __calls: string[] }).__calls.includes(
                    'open_in_vscode',
                ),
            ),
        )
        .toBe(true);

    expect(pageErrors).toEqual([]);
});

test('the context ring is the one session rail toggle', async ({ page }) => {
    const header = await openWorkspace(page);
    const toggles = header.locator('[data-rail-toggle]');

    // * No context usage yet: the ring is still there (empty) and still toggles the rail.
    await expect(toggles).toHaveCount(1);
    await expect(toggles).toHaveAttribute('aria-expanded', 'false');
    await expect(toggles).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(toggles).toHaveAccessibleName(/^Show session rail/);

    await toggles.click();
    await expect(toggles).toHaveAttribute('aria-expanded', 'true');
    await expect(toggles).toHaveAccessibleName(/^Hide session rail/);

    // * A press on the toggle itself closes the rail, not the outside-press handler first and the toggle again.
    await toggles.click();
    await expect(toggles).toHaveAttribute('aria-expanded', 'false');
});

test('the "+" menu opens each panel the old panels menu held', async ({
    page,
}) => {
    const header = await openWorkspace(page);

    await expect(header.getByRole('button', { name: 'Panels' })).toHaveCount(0);

    // * Quick ask opens the side chat of the project.
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-side_chat').click();
    await expect(
        page.getByRole('complementary', { name: 'Quick ask' }),
    ).toBeVisible();

    // * Background tasks and Plans open as tabs of the right pane.
    for (const id of ['background', 'plans']) {
        // * A panel that just opened may still take the focus, which closes a menu opened in the same moment: the menu is opened again until it stays.
        await expect(async () => {
            await page.getByTestId('titlebar-new-tab').click();
            await expect(page.getByTestId(`titlebar-panel-${id}`)).toBeVisible({
                timeout: 1000,
            });
        }).toPass();
        await page.getByTestId(`titlebar-panel-${id}`).click();
        await expect(
            page.locator(`[data-testid="right-pane-tab"][data-panel="${id}"]`),
        ).toHaveAttribute('aria-selected', 'true');
    }
});

test('the file toolbar close button hides the whole files area', async ({
    page,
}) => {
    await openWorkspace(page);
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    const toolbar = page.getByRole('toolbar', { name: 'File tree tools' });
    await expect(toolbar).toBeVisible();
    await expect(page.getByText('Open files appear here')).toBeVisible();
    await toolbar.getByRole('button', { name: 'Hide files' }).click();
    await expect(toolbar).toBeHidden();
    await expect(page.getByText('Open files appear here')).toBeHidden();
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    await page.getByText('example.txt', { exact: true }).first().click();
    const editor = page.getByRole('region', { name: 'File content' });
    await expect(editor).toBeVisible();
    await toolbar.getByRole('button', { name: 'Hide files' }).click();
    await expect(toolbar).toBeHidden();
    await expect(editor).toBeHidden();
    await page.getByTestId('titlebar-new-tab').click();
    await page.getByTestId('titlebar-panel-files').click();
    await expect(toolbar).toBeVisible();
    await expect(editor).toBeVisible();
});
