export function createChatSelection({
    providerSelect,
    workspaceSelect,
    vscode,
}) {
    function selection() {
        return {
            provider: providerSelect.value,
            workspaceId: workspaceSelect.value,
        };
    }

    function setOption(name, value) {
        const { provider, workspaceId } = selection();
        if (workspaceId) {
            vscode.postMessage({
                type: 'set-option',
                name,
                value,
                provider,
                workspaceId,
            });
        }
    }

    return { selection, setOption };
}
