import type { Page } from '@playwright/test';

export async function setupResponsiveSidebar({ page }: { page: Page }) {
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
}
