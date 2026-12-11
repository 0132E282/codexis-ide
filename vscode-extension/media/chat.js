import { createControlUpdater } from './chat-control-updater.js';
import { createRequestFinisher } from './chat-request-finisher.js';
import { createAttachmentRenderer } from './chat-attachments.js';
import { createChatSelection } from './chat-selection.js';
import { createModePicker } from './chat-mode-picker.js';
import { createModelPicker } from './chat-model-picker.js';
import { createChatRenderer } from './chat-rendering.js';
import { createVoiceControls } from './chat-voice.js';

const { document, window, crypto } = globalThis;
const vscode = globalThis.acquireVsCodeApi();
const byId = (id) => document.getElementById(id);
const providerSelect = byId('provider');
const workspaceSelect = byId('workspace');
const modelPickerTrigger = byId('model-picker-trigger');
const modelPicker = byId('model-picker');
const modelSearch = byId('model-search');
const providerTabs = byId('provider-tabs');
const modelList = byId('model-list');
const selectedModelLabel = byId('selected-model-label');
const selectedProviderIcon = byId('selected-provider-icon');
const sessionTabs = byId('session-tabs');
const showSessionsButton = byId('show-sessions');
const newChatButton = byId('new-chat');
byId('left-actions').append(modelPicker.closest('.model-picker'));
const modeSelect = byId('permission-mode');
const modeIconButton = byId('mode-icon');
const modeMenuTrigger = byId('mode-menu-trigger');
const modeMenu = byId('mode-menu');
const modeMenuLabel = byId('mode-menu-label');
const modeMenuOptions = Array.from(modeMenu.querySelectorAll('[data-mode]'));
const worktreeInput = byId('worktree');
const agentTeamInput = byId('agent-team');
const agentTeamControl = byId('agent-team-control');
const openWorktreeButton = byId('open-worktree');
const openCodexisIdeButton = byId('open-codexis-ide');
const messages = byId('messages');
const emptyState = byId('empty-state');
const defaultEmptyStateText = emptyState.textContent;
const status = byId('status');
const composer = byId('composer');
const promptInput = byId('prompt');
const sendButton = byId('send');
const cancelButton = byId('cancel');
const newSessionButton = byId('new-session');
const attachmentsElement = byId('attachments');
const voiceReplyButton = byId('voice-reply');
const microphoneButton = byId('microphone');
const assistantMessages = new Map();
let activeRequestId = '';
let activeSelectionKey = '';
let readOnlySession = false;
let trusted = false;
let workspaceStateReceived = false;
let voiceReply = false;
let lastAnswer = '';
let attachments = [];
let selectionState = {};
const modelState = {
    selectedModel: '',
    pendingModelSelection: undefined,
    activeModelTab: 'favorites',
    modelQuery: '',
    favorites: [],
    modelsByProvider: { codex: [], claude: [] },
};

const { selection, setOption } = createChatSelection({
    providerSelect,
    workspaceSelect,
    vscode,
});

function updateSelection() {
    readOnlySession = false;
    const { provider, workspaceId } = selection();
    const nextSelectionKey = `${provider}|${workspaceId}`;
    if (activeSelectionKey !== nextSelectionKey) {
        messages.replaceChildren();
        assistantMessages.clear();
        emptyState.textContent = defaultEmptyStateText;
        attachments = [];
        renderAttachments();
        activeSelectionKey = nextSelectionKey;
        selectionState = {};
    }
    vscode.postMessage({
        type: 'selection-changed',
        provider,
        workspaceId,
    });
    vscode.postMessage({ type: 'load-models', provider: 'codex' });
    vscode.postMessage({ type: 'load-models', provider: 'claude' });
    promptInput.placeholder = `Hỏi ${provider === 'codex' ? 'Codex' : 'Claude'} về workspace…`;
    updateControls();
    renderModelPicker();
}

const modeControls = createModePicker({
    modeSelect,
    modeIconButton,
    modeMenuTrigger,
    modeMenu,
    modeMenuLabel,
    modeMenuOptions,
});
const updateControls = createControlUpdater({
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
    addFileButton: byId('add-file'),
    voiceReplyButton,
    microphoneButton,
    safetyNote: byId('safety-note'),
    emptyState,
    messages,
    setStatus,
    updateModePicker: () => modeControls.updateModePicker(),
    getState: () => ({
        activeRequestId,
        trusted,
        readOnlySession,
        selectionState,
        workspaceStateReceived,
        voiceReply,
    }),
});

const { renderModelPicker } = createModelPicker({
    document,
    vscode,
    state: modelState,
    providerSelect,
    workspaceSelect,
    modelPickerTrigger,
    modelPicker,
    modelSearch,
    providerTabs,
    modelList,
    selectedModelLabel,
    selectedProviderIcon,
    updateSelection,
});

function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('error-text', isError);
}

const voiceControls = createVoiceControls({
    window,
    document,
    promptInput,
    microphoneButton,
    setStatus,
    isBusy: () => Boolean(activeRequestId),
});

const renderer = createChatRenderer({
    document,
    messages,
    emptyState,
    assistantMessages,
    defaultEmptyStateText,
    providerSelect,
    setLastAnswer: (text) => {
        lastAnswer = text;
    },
    sessionTabs,
    vscode,
});
const {
    renderSessionTabs,
    addMessage,
    renderSessionHistory,
    createAssistantMessage,
    appendAssistantDelta,
    upsertToolEvent,
} = renderer;

const finishRequest = createRequestFinisher({
    assistantMessages,
    getActiveRequestId: () => activeRequestId,
    setActiveRequestId: (requestId) => {
        activeRequestId = requestId;
    },
    updateControls,
});

const { renderAttachments } = createAttachmentRenderer({
    document,
    vscode,
    attachmentsElement,
    getAttachments: () => attachments,
    setAttachments: (items) => {
        attachments = items;
    },
});

function sendPrompt() {
    const text = promptInput.value.trim();
    if (activeRequestId) return;
    if (readOnlySession) {
        setStatus(
            'Đây là lịch sử của project khác. Bắt đầu chat mới trong workspace đang chọn để gửi tin nhắn.',
            true,
        );
        return;
    }
    if (!workspaceSelect.value) {
        setStatus('Mở một workspace trong VS Code để bắt đầu chat.');
        return;
    }
    if (!trusted) {
        setStatus(
            'Hãy tin cậy workspace trong VS Code để cho phép CLI đọc mã nguồn.',
            true,
        );
        return;
    }
    if (!text && attachments.length === 0) {
        return;
    }
    const id = crypto.randomUUID();
    const { provider, workspaceId } = selection();
    const attachmentIds = attachments.map((item) => item.id);
    const attachedPaths = attachments.map((item) => `@${item.relativePath}`);
    activeRequestId = id;
    const visibleText = [text, ...attachedPaths].filter(Boolean).join('\n');
    addMessage('user', 'Bạn', visibleText);
    assistantMessages.set(
        id,
        createAssistantMessage(provider === 'codex' ? 'Codex' : 'Claude'),
    );
    lastAnswer = '';
    promptInput.value = '';
    renderAttachments([]);
    setStatus('Đang chờ phản hồi…');
    updateControls();
    vscode.postMessage({
        type: 'send',
        id,
        provider,
        workspaceId,
        prompt: text,
        attachments: attachmentIds,
    });
}

composer.addEventListener('submit', (event) => {
    event.preventDefault();
    sendPrompt();
});
promptInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendPrompt();
    }
});
providerSelect.addEventListener('change', updateSelection);
workspaceSelect.addEventListener('change', updateSelection);
modelPickerTrigger.addEventListener('click', () => {
    modelPicker.hidden = !modelPicker.hidden;
    modelPickerTrigger.setAttribute(
        'aria-expanded',
        String(!modelPicker.hidden),
    );
    if (!modelPicker.hidden) {
        modelState.activeModelTab = modelState.favorites.length
            ? 'favorites'
            : providerSelect.value;
        modelState.modelQuery = '';
        modelSearch.value = '';
        renderModelPicker();
        modelSearch.focus();
    }
});
modelSearch.addEventListener('input', () => {
    modelState.modelQuery = modelSearch.value;
    renderModelPicker();
    modelSearch.focus();
});
modeSelect.addEventListener('change', () =>
    setOption('mode', modeSelect.value),
);
modeMenuTrigger.addEventListener('click', modeControls.toggleModeMenu);
modeIconButton.addEventListener('click', modeControls.toggleModeMenu);
for (const option of modeMenuOptions) {
    option.addEventListener('click', () => {
        modeSelect.value = option.dataset.mode;
        modeSelect.dispatchEvent(new window.Event('change'));
        modeControls.updateModePicker();
        modeControls.closeModeMenu();
    });
}
document.addEventListener('click', (event) => {
    if (
        !event.target.closest('.mode-picker') &&
        event.target !== modeIconButton &&
        !modeIconButton.contains(event.target)
    ) {
        modeControls.closeModeMenu();
    }
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modeMenu.hidden) {
        modeControls.closeModeMenu();
        modeMenuTrigger.focus();
    }
});
worktreeInput.addEventListener('change', () =>
    setOption('worktree', worktreeInput.checked),
);
agentTeamInput.addEventListener('change', () =>
    setOption('agentTeam', agentTeamInput.checked),
);
byId('add-file').addEventListener('click', () =>
    vscode.postMessage({
        type: 'add-file',
        workspaceId: workspaceSelect.value,
    }),
);
openWorktreeButton.addEventListener('click', () =>
    vscode.postMessage({ type: 'open-worktree', ...selection() }),
);
openCodexisIdeButton.addEventListener('click', () =>
    vscode.postMessage({
        type: 'open-codexis-ide',
        workspaceId: workspaceSelect.value,
    }),
);
voiceReplyButton.addEventListener('click', () => {
    voiceReply = !voiceReply;
    vscode.postMessage({ type: 'voice-reply', enabled: voiceReply });
    updateControls();
});
voiceReplyButton.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    voiceControls.speak(lastAnswer);
});
microphoneButton.addEventListener('click', voiceControls.toggleRecognition);
cancelButton.addEventListener('click', () => {
    if (activeRequestId) {
        vscode.postMessage({ type: 'cancel', id: activeRequestId });
        setStatus('Đang dừng lượt chat…');
        cancelButton.disabled = true;
    }
});
newSessionButton.addEventListener('click', () => {
    const { provider, workspaceId } = selection();
    if (workspaceId) {
        readOnlySession = false;
        messages.replaceChildren();
        assistantMessages.clear();
        emptyState.textContent = defaultEmptyStateText;
        emptyState.hidden = false;
        vscode.postMessage({ type: 'new-session', provider, workspaceId });
    }
});
showSessionsButton.addEventListener('click', () => {
    vscode.postMessage({ type: 'open-sessions' });
});
newChatButton.addEventListener('click', () => {
    const { provider, workspaceId } = selection();
    if (!workspaceId) {
        setStatus('Mở một workspace để bắt đầu chat.');
        return;
    }
    messages.replaceChildren();
    readOnlySession = false;
    assistantMessages.clear();
    emptyState.textContent = defaultEmptyStateText;
    emptyState.hidden = false;
    vscode.postMessage({ type: 'new-session', provider, workspaceId });
});

window.addEventListener('message', (event) => {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'session-header') {
        renderSessionTabs(message.sessions);
        return;
    }
    if (message.type === 'workspace-state') {
        workspaceStateReceived = true;
        trusted = message.trusted === true;
        voiceReply = message.voiceReply === true;
        const previousId = workspaceSelect.value;
        workspaceSelect.replaceChildren();
        for (const folder of message.folders ?? []) {
            if (
                !folder ||
                typeof folder.id !== 'string' ||
                typeof folder.name !== 'string'
            )
                continue;
            const option = document.createElement('option');
            option.value = folder.id;
            option.textContent = folder.name;
            workspaceSelect.append(option);
        }
        const selectedId = [previousId, message.selectedId].find((id) =>
            Array.from(workspaceSelect.options).some(
                (option) => option.value === id,
            ),
        );
        if (selectedId) workspaceSelect.value = selectedId;
        if (!trusted)
            setStatus('Tin cậy workspace trong VS Code để bắt đầu chat.', true);
        else if (!workspaceSelect.value)
            setStatus('Mở một workspace để bắt đầu chat.');
        else setStatus('');
        updateSelection();
        return;
    }
    if (
        message.type === 'activate-session' &&
        Object.hasOwn(modelState.modelsByProvider, message.provider) &&
        typeof message.workspaceId === 'string' &&
        (message.readOnly === true ||
            Array.from(workspaceSelect.options).some(
                (option) => option.value === message.workspaceId,
            ))
    ) {
        if (message.readOnly === true) {
            readOnlySession = true;
            renderSessionHistory(message.history, message.provider);
            setStatus(
                `Đang xem lịch sử thuộc project ${message.workspaceName || ''}. Bắt đầu chat mới để gửi tin nhắn trong workspace đang chọn.`,
            );
            updateControls();
        } else {
            readOnlySession = false;
            providerSelect.value = message.provider;
            workspaceSelect.value = message.workspaceId;
            updateSelection();
            renderSessionHistory(message.history, message.provider);
            setStatus('');
        }
        promptInput.focus();
        return;
    }
    if (
        message.type === 'selection-state' &&
        message.provider === providerSelect.value &&
        message.workspaceId === workspaceSelect.value
    ) {
        selectionState = message;
        if (modelState.pendingModelSelection?.provider === message.provider) {
            modelState.selectedModel = modelState.pendingModelSelection.value;
            modelState.pendingModelSelection = undefined;
            vscode.postMessage({
                type: 'set-option',
                name: 'model',
                value: modelState.selectedModel,
                provider: message.provider,
                workspaceId: message.workspaceId,
            });
        } else {
            modelState.selectedModel = message.model ?? '';
        }
        modeSelect.value = message.mode ?? 'auto';
        worktreeInput.checked = message.worktree === true;
        agentTeamInput.checked = message.agentTeam === true;
        updateControls();
        renderModelPicker();
        if (!activeRequestId && trusted)
            setStatus(
                message.hasSession
                    ? 'Sẽ tiếp tục phiên đã lưu.'
                    : 'Phiên chat mới.',
            );
        return;
    }
    if (
        message.type === 'models' &&
        Object.hasOwn(modelState.modelsByProvider, message.provider)
    ) {
        modelState.modelsByProvider[message.provider] = (
            message.models ?? []
        ).filter(
            (model) =>
                model &&
                typeof model.value === 'string' &&
                typeof model.label === 'string',
        );
        renderModelPicker();
        return;
    }
    if (message.type === 'model-favorites') {
        modelState.favorites = Array.isArray(message.favorites)
            ? message.favorites.filter((item) => typeof item === 'string')
            : [];
        renderModelPicker();
        return;
    }
    if (
        message.type === 'attachments' &&
        message.workspaceId === workspaceSelect.value
    ) {
        renderAttachments(Array.isArray(message.items) ? message.items : []);
        updateControls();
        return;
    }
    if (message.type === 'voice-reply-state') {
        voiceReply = message.enabled === true;
        updateControls();
        return;
    }
    if (message.type === 'turn-started' && message.id === activeRequestId) {
        setStatus(
            message.resumed ? 'Đang tiếp tục phiên đã lưu…' : 'Đang suy nghĩ…',
        );
        cancelButton.disabled = false;
        return;
    }
    if (
        message.type === 'delta' &&
        message.id === activeRequestId &&
        typeof message.text === 'string'
    ) {
        const assistant = assistantMessages.get(message.id);
        if (assistant) {
            const body = appendAssistantDelta(assistant, message.text);
            lastAnswer = assistant.text;
            body.scrollIntoView({ block: 'nearest' });
        }
        return;
    }
    if (message.type === 'tool-event' && message.id === activeRequestId) {
        upsertToolEvent(message);
        return;
    }
    if (message.type === 'turn-finished' && message.id === activeRequestId) {
        setStatus('');
        if (voiceReply) voiceControls.speak(lastAnswer);
        finishRequest(message.id);
        return;
    }
    if (message.type === 'turn-cancelled' && message.id === activeRequestId) {
        setStatus('Đã hủy lượt chat.');
        finishRequest(message.id);
        return;
    }
    if (
        message.type === 'turn-error' &&
        typeof message.error === 'string' &&
        (!message.id || message.id === activeRequestId)
    ) {
        const assistant = assistantMessages.get(activeRequestId);
        if (assistant && !assistant.text) {
            assistant.initialBody.textContent = message.error;
            assistant.article.classList.add('error');
        } else addMessage('error', 'Lỗi', message.error);
        setStatus('', true);
        finishRequest(activeRequestId);
        return;
    }
    if (message.type === 'notice' && typeof message.message === 'string')
        setStatus(message.message);
});

updateControls();
vscode.postMessage({ type: 'ready' });
vscode.postMessage({ type: 'load-model-favorites' });
