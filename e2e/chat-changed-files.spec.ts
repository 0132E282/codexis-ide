import { expect, test } from '@playwright/test';
import { openChat } from './chat-activity-fixture';
import type { Step } from '../src/lib/ide';

const mutation = (
    id: string,
    name: string,
    input: string,
    status: 'ok' | 'error' = 'ok',
): Step => ({
    kind: 'tool',
    id,
    name,
    input,
    status,
    description: '',
    output: status === 'ok' ? 'Applied' : 'Permission denied',
});

test('shows restored successful Codex file changes without diff contents or Git', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    const steps: Step[] = [
        mutation(
            'codex',
            'Edit',
            '/fixture/quota/docs/mockup.html\n/fixture/quota/docs/notes.md',
        ),
        mutation('duplicate', 'Edit', '/fixture/quota/docs/mockup.html'),
        mutation('failed', 'Write', '/fixture/quota/failed.html', 'error'),
        mutation('read', 'Read', '/fixture/quota/README.md'),
        mutation('shell', 'Bash', 'cat /fixture/quota/docs/read-only.html'),
        { kind: 'text', text: 'The mockup was saved in docs/mockup.html.' },
    ];
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'saved-files',
                cli: 'codex',
                prompt: 'Create a mockup',
                answer: '',
                error: null,
                steps: JSON.stringify(steps),
            },
        ],
    });
    await expect(
        page.getByText('The mockup was saved in docs/mockup.html.'),
    ).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/chat-changed-files/current.png',
    });
    const files = page.getByRole('button', { name: /^Xem lại thay đổi:/ });
    await expect(files).toHaveCount(2);
    await expect(files.filter({ hasText: 'mockup.html' })).toHaveCount(1);
    await expect(files.filter({ hasText: 'notes.md' })).toHaveCount(1);
    await expect(files.filter({ hasText: 'failed.html' })).toHaveCount(0);
    await expect(files.filter({ hasText: 'README.md' })).toHaveCount(0);
    await expect(files.filter({ hasText: 'read-only.html' })).toHaveCount(0);
});

test('merges completed event files with Git statuses after the run and excludes prior changes', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openChat(page, 'codex', { prompt: null });
    await page.evaluate(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args) =>
            command === 'local_changes'
                ? {
                      git: true,
                      files: [
                          {
                              path: 'prior.txt',
                              status: 'M',
                              added: 1,
                              removed: 0,
                          },
                      ],
                  }
                : invoke(command, args);
    });
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Create output files');
    await composer.press('Enter');
    await expect
        .poll(() => page.evaluate(() => window.quotaAttempts.length))
        .toBe(1);
    await page.evaluate(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args) =>
            command === 'local_changes'
                ? {
                      git: true,
                      files: [
                          {
                              path: 'prior.txt',
                              status: 'M',
                              added: 1,
                              removed: 0,
                          },
                          {
                              path: 'docs/new.html',
                              status: 'A',
                              added: 2,
                              removed: 0,
                          },
                          {
                              path: 'docs/deleted.md',
                              status: 'D',
                              added: 0,
                              removed: 3,
                          },
                      ],
                  }
                : invoke(command, args);
        for (const [id, input] of [
            ['created', '/fixture/quota/docs/new.html'],
            ['deleted', '/fixture/quota/docs/deleted.md'],
            ['not-in-git', '/fixture/quota/docs/event-only.txt'],
        ]) {
            window.emitActivityEvent(
                'tool',
                JSON.stringify({ id, name: 'Edit', description: '', input }),
            );
            window.emitActivityEvent(
                'toolresult',
                JSON.stringify({ id, output: 'Applied', error: false }),
            );
        }
    });
    const files = page.getByRole('button', { name: /^Xem lại thay đổi:/ });
    await expect(files).toHaveCount(0);
    await page.evaluate(() => window.emitActivityEvent('done', ''));
    await expect(files).toHaveCount(3);
    await expect(files.filter({ hasText: 'new.html' })).toHaveCount(1);
    await expect(files.filter({ hasText: 'new.html' })).toContainText('Tạo');
    await expect(files.filter({ hasText: 'deleted.md' })).toContainText('Xóa');
    await expect(files.filter({ hasText: 'event-only.txt' })).toHaveCount(1);
    await expect(files.filter({ hasText: 'prior.txt' })).toHaveCount(0);
    await page.screenshot({
        path: '.agents/storage/chat-changed-files/merged.png',
    });
});

test('does not claim files from read-only text, failed or unfinished tools', async ({
    page,
}) => {
    const steps: Step[] = [
        mutation('read', 'Read', '/fixture/quota/README.md'),
        mutation('shell', 'Bash', 'cat /fixture/quota/mockup.html'),
        mutation('failed', 'Write', '/fixture/quota/failed.html', 'error'),
        {
            ...mutation('pending', 'Edit', '/fixture/quota/pending.html'),
            status: 'running',
            change: { before: '', after: 'pending' },
        },
        mutation(
            'relative-memory',
            'Write',
            '.claude/projects/test/memory/MEMORY.md',
        ),
        mutation(
            'memory',
            'Write',
            '/users/test/.claude/projects/test/memory/MEMORY.md',
        ),
        {
            kind: 'text',
            text: 'Mockup example.html was not saved because the workspace is read-only.',
        },
    ];
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'readonly',
                cli: 'codex',
                prompt: 'Design a page',
                answer: '',
                error: null,
                steps: JSON.stringify(steps),
            },
        ],
    });
    await expect(
        page.getByText(
            'Mockup example.html was not saved because the workspace is read-only.',
        ),
    ).toBeVisible();
    await expect(
        page.getByRole('button', { name: /^Xem lại thay đổi:/ }),
    ).toHaveCount(0);
    await page.screenshot({
        path: '.agents/storage/chat-changed-files/readonly.png',
    });
});
