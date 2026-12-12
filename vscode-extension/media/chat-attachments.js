export function createAttachmentRenderer({
    document,
    vscode,
    attachmentsElement,
    getAttachments,
    setAttachments,
}) {
    function renderAttachments(items = getAttachments()) {
        setAttachments(items);
        attachmentsElement.replaceChildren();
        attachmentsElement.hidden = items.length === 0;
        for (const item of items) {
            const chip = document.createElement('span');
            chip.className = 'attachment-chip';
            const name = document.createElement('span');
            name.textContent = item.relativePath || item.name;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'attachment-remove';
            remove.textContent = '×';
            remove.title = 'Bỏ tệp đính kèm';
            remove.setAttribute('aria-label', `Bỏ ${item.name}`);
            remove.addEventListener('click', () => {
                vscode.postMessage({ type: 'remove-attachment', id: item.id });
            });
            chip.append(name, remove);
            attachmentsElement.append(chip);
        }
    }

    return { renderAttachments };
}
