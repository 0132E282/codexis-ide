import { expect, test } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';

// * The Pull Requests screen opens from the AppRail "Git" icon; the browser runs on Vite only, so the `session_rail_github_*` commands answer from the fixture below.
const EVIDENCE_DIR = 'docs/plans/github-pull-requests-20261128/evidence';
const ROOT = '/fixture/startup';

type ListScenario =
    | 'ok'
    | 'empty'
    | 'loading'
    | 'failed'
    | 'rejected'
    | 'no_cli'
    | 'signed_out'
    | 'no_remote';

const FIXTURE_PULL_REQUESTS = [
    {
        number: 42,
        title: 'Add the Pull Requests screen',
        url: 'https://github.com/octo/startup/pull/42',
        state: 'OPEN',
        author: 'octo',
        body: null,
        baseRefName: 'main',
        headRefName: 'feature/pull-requests',
        isDraft: false,
        updatedAt: '2026-11-28T10:00:00Z',
    },
    {
        number: 41,
        title: 'Draft: speed up the file tree',
        url: 'https://github.com/octo/startup/pull/41',
        state: 'OPEN',
        author: 'hubot',
        body: null,
        baseRefName: 'main',
        headRefName: 'perf/file-tree',
        isDraft: true,
        updatedAt: '2026-11-27T09:00:00Z',
    },
    {
        number: 40,
        title: 'Fix terminal resize',
        url: 'https://github.com/octo/startup/pull/40',
        state: 'MERGED',
        author: 'octo',
        body: null,
        baseRefName: 'main',
        headRefName: 'fix/terminal-resize',
        isDraft: false,
        updatedAt: '2026-11-26T08:00:00Z',
    },
    {
        number: 39,
        title: 'Translate settings to Vietnamese',
        url: 'https://github.com/octo/startup/pull/39',
        state: 'MERGED',
        author: 'linh',
        body: null,
        baseRefName: 'main',
        headRefName: 'i18n/settings-vi',
        isDraft: false,
        updatedAt: '2026-11-25T08:00:00Z',
    },
    {
        number: 38,
        title: 'Experiment with a new theme',
        url: 'https://github.com/octo/startup/pull/38',
        state: 'CLOSED',
        author: 'hubot',
        body: null,
        baseRefName: 'main',
        headRefName: 'theme/experiment',
        isDraft: false,
        updatedAt: '2026-11-24T08:00:00Z',
    },
];

const READ_COMMANDS = [
    'session_rail_github_pull_requests',
    'session_rail_github_pull_request_body',
    'session_rail_github_pull_request_files',
    'session_rail_github_pull_request_discussion',
];

async function openApp(page: Page, scenario: ListScenario) {
    await page.addInitScript(
        ({ listScenario, pullRequests, root }) => {
            localStorage.setItem('codexis.onboarding.completed', 'true');
            localStorage.setItem('codexis.language', 'en');

            const calls: string[] = [];
            let callbackId = 0;
            const status = (
                ['empty', 'loading', 'ok', 'rejected'] as ListScenario[]
            ).includes(listScenario)
                ? 'ok'
                : listScenario;
            const isOk = status === 'ok';
            const shownPullRequests = listScenario === 'ok' ? pullRequests : [];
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
                workspace_info: { name: 'Startup', root },
                projects_list: { projects: [], selected: null },
                window_is_fullscreen: false,
                terminal_window_root: null,
                workspace_tree: { paths: [], truncated: false },
                local_changes: { git: true, files: [] },
                local_branches: {
                    git: true,
                    current: 'main',
                    local: ['main'],
                    remotes: [],
                },
                git_log: [],
                chat_grid_get: [],
                chat_list: [],
                agent_models: [],
                plan_docs_list: {
                    root,
                    plans: [],
                    skipped: 0,
                    truncated: false,
                },
                background_list: { tasks: [] },
                session_rail_github_pull_requests: {
                    status,
                    repo: isOk
                        ? {
                              owner: 'octo',
                              name: 'startup',
                              url: 'https://github.com/octo/startup',
                          }
                        : null,
                    allCount: shownPullRequests.length,
                    openCount: shownPullRequests.filter(
                        (pull) => pull.state === 'OPEN',
                    ).length,
                    mergedCount: shownPullRequests.filter(
                        (pull) => pull.state === 'MERGED',
                    ).length,
                    pullRequests: shownPullRequests,
                },
                session_rail_github_pull_request_body: {
                    status: 'ok',
                    body: 'Adds a read-only Pull Requests tab next to History.',
                },
                session_rail_github_pull_request_files: {
                    status: 'ok',
                    files: [
                        {
                            path: 'src/components/shell/pull-requests-screen.tsx',
                            additions: 2,
                            deletions: 1,
                            changeType: 'modified',
                            patch: '@@ -1,3 +1,4 @@\n import { useState } from "react";\n-const title = "Old";\n+const title = "Pull Requests";\n+const isReadOnly = true;\n export default title;',
                        },
                        {
                            path: 'README.md',
                            additions: 1,
                            deletions: 0,
                            changeType: 'modified',
                            patch: '@@ -1,1 +1,2 @@\n # Codexis IDE\n+Pull Requests screen.',
                        },
                    ],
                },
                session_rail_github_pull_request_discussion: {
                    status: 'ok',
                    items: [
                        {
                            kind: 'comment',
                            author: 'linh',
                            body: 'Looks good on my machine.',
                            createdAt: '2026-11-28T11:00:00Z',
                            url: 'https://github.com/octo/startup/pull/42#issuecomment-1',
                            state: null,
                            path: null,
                            line: null,
                        },
                    ],
                },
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

                    if (command === 'session_rail_github_pull_requests') {
                        if (listScenario === 'loading') {
                            return new Promise(() => undefined);
                        }
                        if (listScenario === 'rejected') {
                            throw new Error('session_rail.github_failed');
                        }
                    }

                    return command in answers ? answers[command] : null;
                },
            };
            window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
                unregisterListener: () => undefined,
            };
        },
        {
            listScenario: scenario,
            pullRequests: FIXTURE_PULL_REQUESTS,
            root: ROOT,
        },
    );
    await page.goto('/');
}

function invokedCommands(page: Page) {
    return page.evaluate(
        () => (window as unknown as { __calls: string[] }).__calls,
    );
}

async function openPullRequests(page: Page) {
    const rail = page.getByRole('navigation', { name: 'App navigation' });
    const gitButton = rail.getByRole('button', {
        name: 'Git history and branches',
    });

    await gitButton.click();
    await expect(gitButton).toHaveAttribute('aria-current', 'page');
    await expect(
        page
            .getByRole('tablist', { name: 'Git history and branches' })
            .getByRole('tab', { name: 'Pull Requests' }),
    ).toHaveAttribute('aria-selected', 'true');

    return page.getByRole('region', { name: 'Pull Requests' });
}

async function saveEvidence(page: Page, testInfo: TestInfo, name: string) {
    // * One browser writes the evidence, so parallel projects never race on the same file.
    if (testInfo.project.name !== 'chromium') return;

    await page.screenshot({ path: `${EVIDENCE_DIR}/${name}.png` });
}

test.use({ viewport: { width: 1440, height: 900 } });

test('the AppRail icon opens the Pull Requests tab next to History', async ({
    page,
}) => {
    const pageErrors: string[] = [];

    page.on('pageerror', (error) => pageErrors.push(error.message));
    await openApp(page, 'ok');

    const screen = await openPullRequests(page);
    const tabs = page.getByRole('tablist', {
        name: 'Git history and branches',
    });
    const pullRequestsTab = tabs.getByRole('tab', { name: 'Pull Requests' });
    const historyTab = tabs.getByRole('tab', { name: 'History' });

    await expect(screen).toBeVisible();
    await expect(tabs.getByRole('tab')).toHaveText([
        'Pull Requests',
        'History',
    ]);

    // * Keyboard: the History tab and back to Pull Requests with Enter and Space.
    await historyTab.focus();
    await page.keyboard.press('Enter');
    await expect(historyTab).toHaveAttribute('aria-selected', 'true');
    await expect(pullRequestsTab).toHaveAttribute('aria-selected', 'false');
    await expect(screen).toHaveCount(0);

    await pullRequestsTab.focus();
    await page.keyboard.press('Space');
    await expect(pullRequestsTab).toHaveAttribute('aria-selected', 'true');
    await expect(screen).toBeVisible();

    expect(pageErrors).toEqual([]);
});

test('the AppRail icon opens Pull Requests from the keyboard', async ({
    page,
}) => {
    await openApp(page, 'ok');

    const gitButton = page
        .getByRole('navigation', { name: 'App navigation' })
        .getByRole('button', { name: 'Git history and branches' });

    await expect(gitButton).not.toHaveAttribute('aria-current', 'page');
    await gitButton.focus();
    await page.keyboard.press('Enter');
    await expect(gitButton).toHaveAttribute('aria-current', 'page');
    await expect(
        page.getByRole('region', { name: 'Pull Requests' }),
    ).toBeVisible();
});

test('filters, counts, search and preview read the fixture pull requests', async ({
    page,
}, testInfo) => {
    await openApp(page, 'ok');

    const screen = await openPullRequests(page);
    const notMerged = screen.getByRole('button', { name: /^Not merged/ });
    const merged = screen.getByRole('button', { name: /^Merged\s*\d+$/ });
    const search = screen.getByRole('textbox', {
        name: 'Search pull requests...',
    });
    const pullRequestButtons = screen.locator('aside ul button');

    // * The repository from origin, the total of every state and the filter counts.
    await expect(
        screen
            .getByRole('complementary')
            .first()
            .getByRole('link', { name: 'octo/startup' }),
    ).toHaveAttribute('href', 'https://github.com/octo/startup');
    await expect(screen.locator('h1 + span')).toHaveText('5');
    await expect(notMerged).toHaveText('Not merged3');
    await expect(merged).toHaveText('Merged2');

    // * Not merged (default): the open pull requests and the closed one.
    await expect(notMerged).toHaveAttribute('aria-pressed', 'true');
    await expect(pullRequestButtons).toHaveCount(3);
    await expect(screen.getByRole('heading', { name: /^Open/ })).toHaveText(
        'Open2',
    );
    await expect(screen.getByRole('heading', { name: /^Closed/ })).toHaveText(
        'Closed1',
    );
    await expect(
        screen.getByText('Select a pull request to preview it here.'),
    ).toBeVisible();
    await saveEvidence(page, testInfo, 'pull-requests-list');

    await merged.click();
    await expect(merged).toHaveAttribute('aria-pressed', 'true');
    await expect(notMerged).toHaveAttribute('aria-pressed', 'false');
    await expect(pullRequestButtons).toHaveCount(2);
    await expect(pullRequestButtons).toContainText([
        'Fix terminal resize',
        'Translate settings to Vietnamese',
    ]);

    // * Search matches title, number, author and branches within the filter.
    await search.fill('linh');
    await expect(pullRequestButtons).toHaveCount(1);
    await expect(pullRequestButtons).toContainText([
        'Translate settings to Vietnamese',
    ]);
    await search.fill('nothing matches this');
    await expect(pullRequestButtons).toHaveCount(0);
    await expect(
        screen.getByText('No pull requests match your search.'),
    ).toBeVisible();
    await screen.getByRole('button', { name: 'Clear search' }).click();
    await expect(search).toHaveValue('');
    await expect(pullRequestButtons).toHaveCount(2);

    await notMerged.click();
    await search.fill('42');
    await expect(pullRequestButtons).toHaveCount(1);
    await pullRequestButtons.first().click();
    await expect(pullRequestButtons.first()).toHaveAttribute(
        'aria-pressed',
        'true',
    );

    // * Preview: header, GitHub link, changed files and the summary tab.
    const preview = screen.locator('article').first();

    await expect(
        preview.getByRole('heading', { name: 'Add the Pull Requests screen' }),
    ).toBeVisible();
    await expect(preview.getByText('#42', { exact: true })).toBeVisible();
    await expect(
        preview.getByRole('link', { name: 'Open on GitHub' }).first(),
    ).toHaveAttribute('href', 'https://github.com/octo/startup/pull/42');
    await expect(preview.getByRole('tab', { name: 'Changes' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect(preview.getByText('2 files changed')).toBeVisible();
    await saveEvidence(page, testInfo, 'pull-request-preview-changes');

    await preview.getByRole('tab', { name: 'Summary' }).click();
    await expect(
        preview.getByText(
            'Adds a read-only Pull Requests tab next to History.',
        ),
    ).toBeVisible();
    await expect(preview.getByText('Looks good on my machine.')).toBeVisible();
    await saveEvidence(page, testInfo, 'pull-request-preview-summary');

    // * Only the read commands of the screen ran; nothing wrote to GitHub.
    const githubCalls = (await invokedCommands(page)).filter((command) =>
        command.startsWith('session_rail_github'),
    );

    expect(githubCalls.length).toBeGreaterThan(0);
    expect(
        githubCalls.filter((command) => !READ_COMMANDS.includes(command)),
    ).toEqual([]);
});

const STATE_CASES: {
    scenario: ListScenario;
    message: string;
    evidence?: string;
}[] = [
    {
        scenario: 'empty',
        message: 'There are no pull requests in this repository.',
        evidence: 'pull-requests-empty',
    },
    {
        scenario: 'loading',
        message: 'Loading pull requests…',
        evidence: 'pull-requests-loading',
    },
    {
        scenario: 'failed',
        message: 'Could not load pull requests from GitHub.',
        evidence: 'pull-requests-error',
    },
    {
        scenario: 'rejected',
        message: 'Could not load pull requests from GitHub.',
    },
    {
        scenario: 'no_cli',
        message: 'GitHub CLI (`gh`) is not installed.',
        evidence: 'pull-requests-no-cli',
    },
    {
        scenario: 'signed_out',
        message: 'Sign in to GitHub CLI to view pull requests.',
        evidence: 'pull-requests-signed-out',
    },
    {
        scenario: 'no_remote',
        message: 'This project has no GitHub origin remote.',
        evidence: 'pull-requests-no-remote',
    },
];

for (const { scenario, message, evidence } of STATE_CASES) {
    test(`the ${scenario} state is shown clearly`, async ({
        page,
    }, testInfo) => {
        await openApp(page, scenario);

        const screen = await openPullRequests(page);

        await expect(screen.getByText(message, { exact: true })).toBeVisible();
        await expect(screen.locator('aside ul button')).toHaveCount(0);
        await expect(
            screen.getByRole('button', { name: /^Not merged/ }),
        ).toHaveText('Not merged0');
        await expect(
            screen.getByRole('button', { name: /^Merged\s*\d+$/ }),
        ).toHaveText('Merged0');

        if (evidence) {
            await saveEvidence(page, testInfo, evidence);
        }
    });
}
