import { expect, test, type Locator, type Page } from '@playwright/test';
import { openApp, openChat } from './chat-drag-fixture';

const treeOf = (page: Page) =>
    page.getByRole('complementary', { name: /^Cây thư mục / });
const widthOf = async (element: Locator) =>
    Math.round((await element.boundingBox())?.width ?? 0);

async function showEditor(page: Page) {
    await openChat(page, 'Chat 1');
    const tree = treeOf(page);
    if (!(await tree.isVisible())) {
        await page.getByTestId('titlebar-new-tab').click();
        await page.getByTestId('titlebar-panel-files').click();
    }
    await tree.getByText('README.md', { exact: true }).click();
    await expect(
        page.getByRole('region', { name: 'Nội dung tệp', exact: true }),
    ).toBeVisible();
}

async function dragHandle(page: Page, handle: Locator, delta: number) {
    const box = await handle.boundingBox();
    if (box === null) throw new Error('The tree resize handle is not visible');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta, y, { steps: 8 });
    await page.mouse.up();
}

for (const placement of ['left', 'right'] as const) {
    test(`resizes the ${placement} file tree with pointer and keyboard and keeps its width`, async ({
        page,
    }) => {
        await page.addInitScript(
            (placement) =>
                localStorage.setItem('ide.placement.file-tree', placement),
            placement,
        );
        await openApp(page);
        await showEditor(page);
        const tree = treeOf(page);
        const handle = tree.getByRole('separator', {
            name: 'Đổi độ rộng cây thư mục',
        });
        await expect(handle).toBeVisible();
        await expect(handle).toHaveAttribute('aria-orientation', 'vertical');
        await handle.hover();
        expect(
            await handle.evaluate(
                (element) => getComputedStyle(element).cursor,
            ),
        ).toBe('col-resize');
        expect((await handle.boundingBox())?.width).toBeGreaterThanOrEqual(6);
        const direction = placement === 'left' ? 1 : -1;
        const initialWidth = await widthOf(tree);
        await dragHandle(page, handle, 80 * direction);
        await expect.poll(() => widthOf(tree)).toBe(initialWidth + 80);
        await expect(handle).toHaveAttribute(
            'aria-valuenow',
            String(initialWidth + 80),
        );
        await dragHandle(page, handle, -40 * direction);
        await expect.poll(() => widthOf(tree)).toBe(initialWidth + 40);
        await handle.focus();
        await handle.press(placement === 'left' ? 'ArrowRight' : 'ArrowLeft');
        const savedWidth = initialWidth + 56;
        await expect.poll(() => widthOf(tree)).toBe(savedWidth);
        expect(
            await page.evaluate(() =>
                localStorage.getItem('ai-chat.width.tree'),
            ),
        ).toBe(String(savedWidth));
        await handle.hover();
        await page.screenshot({
            path: `.agents/storage/file-tree-resize/${placement}-result.png`,
        });
        await page.reload();
        await showEditor(page);
        await expect.poll(() => widthOf(tree)).toBe(savedWidth);
        await dragHandle(page, handle, 400 * direction);
        await expect
            .poll(() => widthOf(tree))
            .toBe(Number(await handle.getAttribute('aria-valuemax')));
        await dragHandle(page, handle, -400 * direction);
        await expect
            .poll(() => widthOf(tree))
            .toBe(Number(await handle.getAttribute('aria-valuemin')));
        await dragHandle(page, handle, 80 * direction);
        await handle.hover();
        await page.screenshot({
            path: `.agents/storage/file-tree-resize/${placement}-bounds.png`,
        });
        expect(
            await page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
        ).toBe(true);
        await page.setViewportSize({ width: 1100, height: 900 });
        await expect(handle).toBeVisible();
        expect(
            await page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
        ).toBe(true);
        await page.screenshot({
            path: `.agents/storage/file-tree-resize/${placement}-narrow.png`,
        });
    });
}

test('copies the full local path while keeping copy-name separate', async ({
    page,
}) => {
    await page.addInitScript(() =>
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
                writeText: async (text: string) => {
                    localStorage.setItem('copied-file-path', text);
                },
            },
        }),
    );
    await openApp(page);
    await showEditor(page);
    const file = treeOf(page).getByText('README.md', { exact: true });
    await file.click({ button: 'right' });
    await page
        .getByRole('menuitem', { name: 'Sao chép đường dẫn', exact: true })
        .click();
    await expect
        .poll(() =>
            page.evaluate(() => localStorage.getItem('copied-file-path')),
        )
        .toBe('/fixture/alpha/README.md');
    await file.click({ button: 'right' });
    await page
        .getByRole('menuitem', { name: 'Sao chép tên tệp', exact: true })
        .click();
    await expect
        .poll(() =>
            page.evaluate(() => localStorage.getItem('copied-file-path')),
        )
        .toBe('README.md');
    await file.click({ button: 'right' });
    await page.screenshot({
        path: '.agents/storage/file-tree-resize/copy-path-menu.png',
    });
});
