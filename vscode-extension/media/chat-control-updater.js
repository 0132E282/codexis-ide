export function createControlUpdater({
    window,
    workspaceSelect,
    providerSelect,
    promptInput,
    sendButton,
    modelPickerTrigger,
    newChatButton,
    modeSelect,
    modeIconButton,
    modeMenuTrigger,
    worktreeInput,
    agentTeamControl,
    agentTeamInput,
    newSessionButton,
    cancelButton,
    openWorktreeButton,
    openCodexisIdeButton,
    addFileButton,
    voiceReplyButton,
    microphoneButton,
    safetyNote,
    emptyState,
    messages,
    setStatus,
    updateModePicker,
    getState,
}) {
    function updateControls() {
        const state = getState();
        const hasWorkspace = Boolean(workspaceSelect.value);
        const isBusy = Boolean(state.activeRequestId);
        const available =
            state.trusted && hasWorkspace && !state.readOnlySession;
        promptInput.disabled = !available || isBusy;
        sendButton.disabled = !available || isBusy;
        providerSelect.disabled = isBusy;
        workspaceSelect.disabled = isBusy || workspaceSelect.options.length < 2;
        modelPickerTrigger.disabled = isBusy;
        newChatButton.disabled = isBusy;
        modeSelect.disabled = !available || isBusy;
        modeIconButton.disabled = !available || isBusy;
        modeMenuTrigger.disabled = !available || isBusy;
        worktreeInput.disabled =
            !available ||
            isBusy ||
            state.selectionState.worktreeLocked === true;
        agentTeamControl.hidden = providerSelect.value !== 'claude';
        agentTeamInput.disabled = !available || isBusy;
        newSessionButton.disabled = isBusy || !hasWorkspace;
        cancelButton.hidden = !isBusy;
        openWorktreeButton.hidden = !state.selectionState.worktreePath;
        openWorktreeButton.disabled = isBusy;
        openCodexisIdeButton.disabled = !hasWorkspace;
        addFileButton.disabled = !available || isBusy;
        voiceReplyButton.disabled = !('speechSynthesis' in window);
        const hasSpeechInput =
            'SpeechRecognition' in window ||
            'webkitSpeechRecognition' in window;
        microphoneButton.disabled = !hasSpeechInput || !available || isBusy;
        microphoneButton.title = hasSpeechInput
            ? 'Nhập tin nhắn bằng giọng nói'
            : 'Trình duyệt webview này không hỗ trợ nhận dạng giọng nói';
        if (!isBusy && state.workspaceStateReceived) {
            if (!hasWorkspace) {
                setStatus('Mở một workspace trong VS Code để bắt đầu chat.');
            } else if (!state.trusted) {
                setStatus(
                    'Hãy tin cậy workspace trong VS Code để cho phép CLI đọc mã nguồn.',
                    true,
                );
            }
        }
        voiceReplyButton.title =
            'Bật đọc câu trả lời; nhấp chuột phải để đọc câu trả lời gần nhất';
        if (!('speechSynthesis' in window)) {
            voiceReplyButton.title =
                'Trình duyệt webview này không hỗ trợ đọc câu trả lời';
        }
        safetyNote.textContent =
            modeSelect.value === 'read-only'
                ? 'Read-only · Không sửa tệp'
                : modeSelect.value === 'skip-permissions'
                  ? 'Skip permissions · Bỏ qua xác nhận và sandbox'
                  : 'Auto · CLI tự áp dụng quyền của nó';
        updateModePicker();
        voiceReplyButton.setAttribute('aria-pressed', String(state.voiceReply));
        voiceReplyButton.classList.toggle('active', state.voiceReply);
        emptyState.hidden = messages.childElementCount > 0;
    }

    return updateControls;
}
