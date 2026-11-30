import { expect, test } from '@playwright/test';

test('the app page loads', async ({ page }) => {
    const pageErrors: string[] = [];

    page.on('pageerror', (error) => pageErrors.push(error.message));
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
                    return {
                        language: 'vi',
                        appearance: 'dark',
                        codeColors: 'auto',
                        voiceEngine: 'system',
                        voiceRate: 100,
                        plansDir: 'docs/plans',
                        storageWarnings: true,
                        storageWarnMultiplier: 1,
                        terminalFontSize: 12,
                    };
                }

                if (command === 'workspace_info') {
                    return { name: 'Startup', root: '/fixture/startup' };
                }

                if (command === 'projects_list') {
                    return { projects: [], selected: null };
                }

                if (command === 'window_is_fullscreen') return false;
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
                if (
                    command === 'chat_grid_get' ||
                    command === 'chat_list' ||
                    command === 'agent_models'
                ) {
                    return [];
                }
                if (command === 'plugin:event|listen') return 1;
                if (command === 'plugin:event|unlisten') return true;

                return null;
            },
        };

        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    });

    await page.goto('/');

    await expect(page.locator('#root')).toBeAttached();
    await expect(
        page.getByText('Nhắn tin để làm việc với AI trong dự án này.'),
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
});
