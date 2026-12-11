(() => {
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
    const modeMenuOptions = Array.from(
        modeMenu.querySelectorAll('[data-mode]'),
    );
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
    let recognition;
    let recognitionActive = false;
    let selectedModel = '';
    let pendingModelSelection;
    let activeModelTab = 'favorites';
    let modelQuery = '';
    let favorites = [];
    const modelsByProvider = { codex: [], claude: [] };
    const providerDetails = {
        codex: { label: 'Codex' },
        claude: { label: 'Claude' },
    };
    const providerIconUris = {
        codex: document.body.dataset.codexIcon,
        claude: document.body.dataset.claudeIcon,
    };

    function createProviderIcon(provider) {
        const icon = document.createElement('img');
        icon.className = 'provider-icon';
        icon.src = providerIconUris[provider];
        icon.alt = '';
        return icon;
    }

    function selection() {
        return {
            provider: providerSelect.value,
            workspaceId: workspaceSelect.value,
        };
    }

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

    function updateControls() {
        const hasWorkspace = Boolean(workspaceSelect.value);
        const isBusy = Boolean(activeRequestId);
        const available = trusted && hasWorkspace && !readOnlySession;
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
            !available || isBusy || selectionState.worktreeLocked === true;
        agentTeamControl.hidden = providerSelect.value !== 'claude';
        agentTeamInput.disabled = !available || isBusy;
        newSessionButton.disabled = isBusy || !hasWorkspace;
        cancelButton.hidden = !isBusy;
        openWorktreeButton.hidden = !selectionState.worktreePath;
        openWorktreeButton.disabled = isBusy;
        openCodexisIdeButton.disabled = !hasWorkspace;
        byId('add-file').disabled = !available || isBusy;
        voiceReplyButton.disabled = !('speechSynthesis' in window);
        const hasSpeechInput =
            'SpeechRecognition' in window ||
            'webkitSpeechRecognition' in window;
        microphoneButton.disabled = !hasSpeechInput || !available || isBusy;
        microphoneButton.title = hasSpeechInput
            ? 'Nhập tin nhắn bằng giọng nói'
            : 'Trình duyệt webview này không hỗ trợ nhận dạng giọng nói';
        if (!isBusy && workspaceStateReceived) {
            if (!hasWorkspace) {
                setStatus('Mở một workspace trong VS Code để bắt đầu chat.');
            } else if (!trusted) {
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
        byId('safety-note').textContent =
            modeSelect.value === 'read-only'
                ? 'Read-only · Không sửa tệp'
                : modeSelect.value === 'skip-permissions'
                  ? 'Skip permissions · Bỏ qua xác nhận và sandbox'
                  : 'Auto · CLI tự áp dụng quyền của nó';
        updateModePicker();
        voiceReplyButton.setAttribute('aria-pressed', String(voiceReply));
        voiceReplyButton.classList.toggle('active', voiceReply);
        emptyState.hidden = messages.childElementCount > 0;
    }

    function updateModePicker() {
        const selectedMode = modeSelect.value;
        const isReadOnly = selectedMode === 'read-only';
        const skipsPermissions = selectedMode === 'skip-permissions';
        modeMenuLabel.textContent = isReadOnly
            ? 'Plan'
            : skipsPermissions
              ? 'Skip permissions'
              : 'Auto';
        modeIconButton.title = isReadOnly
            ? 'Chế độ Plan · chỉ đọc'
            : skipsPermissions
              ? 'Bỏ qua xác nhận và sandbox · chỉ dùng trong môi trường bạn tin cậy'
              : 'Chế độ Auto · CLI tự áp dụng quyền';
        modeIconButton.setAttribute('aria-label', modeIconButton.title);
        for (const option of modeMenuOptions) {
            option.setAttribute(
                'aria-checked',
                String(option.dataset.mode === modeSelect.value),
            );
        }
    }

    function toggleModeMenu() {
        modeMenu.hidden = !modeMenu.hidden;
        const isExpanded = !modeMenu.hidden;
        modeMenuTrigger.setAttribute('aria-expanded', String(isExpanded));
        modeIconButton.setAttribute('aria-expanded', String(isExpanded));
    }

    function closeModeMenu() {
        modeMenu.hidden = true;
        modeMenuTrigger.setAttribute('aria-expanded', 'false');
        modeIconButton.setAttribute('aria-expanded', 'false');
    }

    function renderSessionTabs(sessions) {
        const validSessions = Array.isArray(sessions)
            ? sessions.filter(
                  (session) =>
                      session &&
                      typeof session.id === 'string' &&
                      typeof session.title === 'string',
              )
            : [];
        if (!validSessions.some((session) => session.active)) {
            validSessions.push({ id: '', title: 'Untitled', active: true });
        }
        sessionTabs.replaceChildren();
        for (const session of validSessions) {
            const tab = document.createElement('button');
            tab.className = 'session-tab';
            tab.type = 'button';
            tab.role = 'tab';
            tab.textContent = session.title || 'Untitled';
            tab.title = session.tooltip || session.title || 'Untitled';
            tab.setAttribute('aria-selected', String(session.active === true));
            tab.tabIndex = session.active ? 0 : -1;
            if (session.active) tab.classList.add('active');
            if (session.id) {
                tab.addEventListener('click', () => {
                    vscode.postMessage({
                        type: 'select-chat-tab',
                        entryId: session.id,
                    });
                });
            } else {
                tab.disabled = true;
            }
            sessionTabs.append(tab);
        }
    }

    function getModelChoices() {
        return ['codex', 'claude'].flatMap((provider) => [
            { provider, value: '', label: 'Mặc định' },
            ...modelsByProvider[provider]
                .filter((model) => model.value)
                .map((model) => ({ provider, ...model })),
        ]);
    }

    function modelKey(choice) {
        return `${choice.provider}:${choice.value || 'default'}`;
    }

    function renderModelPicker() {
        const currentProvider = providerSelect.value;
        const currentChoice = getModelChoices().find(
            (choice) =>
                choice.provider === currentProvider &&
                choice.value === selectedModel,
        );
        selectedProviderIcon.replaceChildren(
            createProviderIcon(currentProvider),
        );
        selectedModelLabel.textContent =
            currentChoice?.label ?? (selectedModel || 'Mặc định');
        providerTabs.replaceChildren();
        const tabs = [
            { id: 'favorites', label: 'Yêu thích', icon: '☆' },
            ...['codex', 'claude'].map((provider) => ({
                id: provider,
                label: providerDetails[provider].label,
                iconProvider: provider,
            })),
        ];
        for (const tab of tabs) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'provider-tab';
            button.setAttribute('role', 'tab');
            button.setAttribute(
                'aria-selected',
                String(activeModelTab === tab.id),
            );
            button.title = tab.label;
            button.setAttribute('aria-label', tab.label);
            if (tab.iconProvider) {
                button.append(createProviderIcon(tab.iconProvider));
            } else {
                button.textContent = tab.icon;
            }
            button.addEventListener('click', () => {
                activeModelTab = tab.id;
                renderModelPicker();
            });
            providerTabs.append(button);
        }
        const query = modelQuery.trim().toLocaleLowerCase();
        const choices = getModelChoices().filter((choice) => {
            const matchesTab =
                activeModelTab === 'favorites'
                    ? favorites.includes(modelKey(choice))
                    : choice.provider === activeModelTab;
            return (
                matchesTab &&
                (!query ||
                    choice.label.toLocaleLowerCase().includes(query) ||
                    providerDetails[choice.provider].label
                        .toLocaleLowerCase()
                        .includes(query))
            );
        });
        modelList.replaceChildren();
        if (choices.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'model-empty';
            empty.textContent =
                activeModelTab === 'favorites'
                    ? 'Chưa có model yêu thích.'
                    : 'Không tìm thấy model.';
            modelList.append(empty);
            return;
        }
        for (const choice of choices) {
            const row = document.createElement('div');
            row.className = 'model-choice';
            const choose = document.createElement('button');
            choose.type = 'button';
            choose.className = 'model-choice-button';
            const selected =
                choice.provider === currentProvider &&
                choice.value === selectedModel;
            const check = document.createElement('span');
            check.className = 'model-check';
            check.textContent = selected ? '✓' : '';
            const label = document.createElement('span');
            label.className = 'model-choice-label';
            label.textContent = choice.label;
            const radio = document.createElement('span');
            radio.className = selected ? 'model-radio selected' : 'model-radio';
            radio.setAttribute('aria-hidden', 'true');
            choose.append(check, radio, label);
            choose.title = `${choice.label} · ${providerDetails[choice.provider].label}`;
            choose.addEventListener('click', () => {
                const changedProvider =
                    providerSelect.value !== choice.provider;
                providerSelect.value = choice.provider;
                selectedModel = choice.value;
                const workspaceId = workspaceSelect.value;
                if (workspaceId) {
                    pendingModelSelection = undefined;
                    vscode.postMessage({
                        type: 'set-option',
                        name: 'model',
                        value: selectedModel,
                        provider: choice.provider,
                        workspaceId,
                    });
                } else {
                    pendingModelSelection = {
                        provider: choice.provider,
                        value: selectedModel,
                    };
                }
                if (changedProvider) updateSelection();
                modelPicker.hidden = true;
                modelPickerTrigger.setAttribute('aria-expanded', 'false');
                renderModelPicker();
            });
            const favorite = document.createElement('button');
            favorite.type = 'button';
            favorite.className = 'model-favorite';
            const isFavorite = favorites.includes(modelKey(choice));
            favorite.textContent = isFavorite ? '★' : '☆';
            favorite.setAttribute(
                'aria-label',
                `${isFavorite ? 'Bỏ' : 'Thêm'} ${choice.label} ${isFavorite ? 'khỏi' : 'vào'} yêu thích`,
            );
            favorite.setAttribute('aria-pressed', String(isFavorite));
            favorite.addEventListener('click', () => {
                const key = modelKey(choice);
                favorites = isFavorite
                    ? favorites.filter((item) => item !== key)
                    : [...favorites, key];
                vscode.postMessage({ type: 'set-model-favorites', favorites });
                renderModelPicker();
            });
            row.append(choose, favorite);
            modelList.append(row);
        }
    }

    function setStatus(message, isError = false) {
        status.textContent = message;
        status.classList.toggle('error-text', isError);
    }

    function addMessage(role, label, text = '') {
        const article = document.createElement('article');
        article.className = `message ${role}`;
        const title = document.createElement('span');
        title.className = 'message-label';
        title.textContent = label;
        const body = document.createElement('pre');
        body.className = `message-body ${role === 'assistant' ? 'assistant-text' : ''}`;
        body.textContent = text;
        article.append(title, body);
        messages.append(article);
        emptyState.hidden = true;
        return body;
    }

    function renderSessionHistory(
        history,
        historyProvider = providerSelect.value,
    ) {
        messages.replaceChildren();
        assistantMessages.clear();
        lastAnswer = '';
        const validHistory = Array.isArray(history)
            ? history.filter(
                  (item) =>
                      item &&
                      (item.role === 'user' || item.role === 'assistant') &&
                      typeof item.text === 'string' &&
                      item.text.length > 0,
              )
            : [];
        for (const item of validHistory) {
            addMessage(
                item.role,
                item.role === 'user'
                    ? 'Bạn'
                    : historyProvider === 'codex'
                      ? 'Codex'
                      : 'Claude',
                item.text,
            );
            if (item.role === 'assistant') lastAnswer = item.text;
        }
        emptyState.textContent = validHistory.length
            ? defaultEmptyStateText
            : 'Không tìm thấy lịch sử cục bộ cho phiên này.';
        emptyState.hidden = validHistory.length > 0;
    }

    function createAssistantMessage(label) {
        const initialBody = addMessage('assistant', label);
        return {
            article: initialBody.parentElement,
            initialBody,
            lastNode: initialBody,
            text: '',
            toolRows: new Map(),
        };
    }

    function appendAssistantDelta(message, text) {
        let body = message.lastNode;
        if (!body.classList.contains('assistant-text')) {
            body = document.createElement('pre');
            body.className = 'assistant-text';
            message.article.append(body);
            message.lastNode = body;
        }
        body.textContent += text;
        message.text += text;
        return body;
    }

    function appendToolDetail(container, label, text) {
        if (typeof text !== 'string' || text === '') return;
        const section = document.createElement('div');
        section.className = 'tool-detail-section';
        const heading = document.createElement('span');
        heading.className = 'tool-detail-label';
        heading.textContent = label;
        const content = document.createElement('pre');
        content.className = 'tool-detail-text';
        content.textContent = text;
        section.append(heading, content);
        container.append(section);
    }

    function upsertToolEvent(message) {
        const assistant = assistantMessages.get(message.id);
        const incoming = message.tool;
        if (
            !assistant ||
            !incoming ||
            typeof incoming.id !== 'string' ||
            typeof incoming.name !== 'string'
        ) {
            return;
        }

        const previous = assistant.toolRows.get(incoming.id);
        const details = previous?.element ?? document.createElement('details');
        const oldData = previous?.data ?? {};
        const tool = { ...oldData, ...incoming };
        tool.status = ['running', 'ok', 'error'].includes(incoming.status)
            ? incoming.status
            : oldData.status || 'running';
        if (incoming.name === 'Tool result' && oldData.name) {
            tool.name = oldData.name;
        }
        for (const key of ['description', 'input', 'output']) {
            if (!incoming[key] && oldData[key]) tool[key] = oldData[key];
        }
        if (
            (!Array.isArray(incoming.files) || incoming.files.length === 0) &&
            oldData.files
        ) {
            tool.files = oldData.files;
        }
        const wasOpen = details.open;
        details.className = `tool-event ${tool.status || 'running'}`;
        const summary = document.createElement('summary');
        summary.className = 'tool-summary';
        const marker = document.createElement('span');
        marker.className = 'tool-status-marker';
        marker.setAttribute('aria-hidden', 'true');
        const name = document.createElement('strong');
        name.className = 'tool-name';
        name.textContent = tool.name;
        const description = document.createElement('span');
        description.className = 'tool-description';
        description.textContent = tool.description || tool.input || '';
        summary.append(marker, name, description);

        const content = document.createElement('div');
        content.className = 'tool-details';
        appendToolDetail(content, 'IN', tool.input);
        if (Array.isArray(tool.files)) {
            for (const file of tool.files) {
                if (!file || typeof file.path !== 'string') continue;
                const fileRow = document.createElement('div');
                fileRow.className = 'tool-file';
                const kind = document.createElement('span');
                kind.className = 'tool-file-kind';
                kind.textContent =
                    typeof file.kind === 'string' ? file.kind : 'change';
                const filePath = document.createElement('code');
                filePath.textContent = file.path;
                fileRow.append(kind, filePath);
                content.append(fileRow);
                appendToolDetail(content, 'BEFORE', file.before);
                appendToolDetail(content, 'AFTER', file.after);
            }
        }
        appendToolDetail(content, 'OUT', tool.output);
        const openByDefault = tool.status === 'error';
        details.replaceChildren(summary, content);
        details.open = wasOpen || openByDefault;
        if (!previous) {
            assistant.article.append(details);
            assistant.lastNode = details;
        }
        assistant.toolRows.set(incoming.id, { element: details, data: tool });
        if (assistant.lastNode === details)
            details.scrollIntoView({ block: 'nearest' });
    }

    function finishRequest(requestId) {
        if (activeRequestId === requestId) {
            assistantMessages.delete(requestId);
            activeRequestId = '';
            updateControls();
        }
    }

    function renderAttachments(items = attachments) {
        attachments = items;
        attachmentsElement.replaceChildren();
        attachmentsElement.hidden = attachments.length === 0;
        for (const item of attachments) {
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
        const attachedPaths = attachments.map(
            (item) => `@${item.relativePath}`,
        );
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

    function setupRecognition() {
        const SpeechRecognition =
            window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            return;
        }
        recognition = new SpeechRecognition();
        recognition.lang = document.documentElement.lang || 'vi-VN';
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.addEventListener('result', (event) => {
            let transcript = '';
            for (
                let index = event.resultIndex;
                index < event.results.length;
                index += 1
            ) {
                transcript += event.results[index][0].transcript;
            }
            promptInput.value = `${promptInput.value}${promptInput.value ? ' ' : ''}${transcript}`;
        });
        recognition.addEventListener('error', (event) =>
            setStatus(`Nhận dạng giọng nói: ${event.error}`, true),
        );
        recognition.addEventListener('start', () => {
            recognitionActive = true;
            microphoneButton.classList.add('active');
            setStatus('Đang nghe…');
        });
        recognition.addEventListener('end', () => {
            recognitionActive = false;
            microphoneButton.classList.remove('active');
            if (!activeRequestId) setStatus('');
        });
    }

    function speak(text) {
        if (!text || !('speechSynthesis' in window)) {
            return;
        }
        window.speechSynthesis.cancel();
        const utterance = new window.SpeechSynthesisUtterance(text);
        utterance.lang = document.documentElement.lang || 'vi-VN';
        window.speechSynthesis.speak(utterance);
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
            activeModelTab = favorites.length
                ? 'favorites'
                : providerSelect.value;
            modelQuery = '';
            modelSearch.value = '';
            renderModelPicker();
            modelSearch.focus();
        }
    });
    modelSearch.addEventListener('input', () => {
        modelQuery = modelSearch.value;
        renderModelPicker();
        modelSearch.focus();
    });
    modeSelect.addEventListener('change', () =>
        setOption('mode', modeSelect.value),
    );
    modeMenuTrigger.addEventListener('click', toggleModeMenu);
    modeIconButton.addEventListener('click', toggleModeMenu);
    for (const option of modeMenuOptions) {
        option.addEventListener('click', () => {
            modeSelect.value = option.dataset.mode;
            modeSelect.dispatchEvent(new window.Event('change'));
            updateModePicker();
            closeModeMenu();
        });
    }
    document.addEventListener('click', (event) => {
        if (
            !event.target.closest('.mode-picker') &&
            event.target !== modeIconButton &&
            !modeIconButton.contains(event.target)
        ) {
            closeModeMenu();
        }
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !modeMenu.hidden) {
            closeModeMenu();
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
        speak(lastAnswer);
    });
    microphoneButton.addEventListener('click', () => {
        if (!recognition) {
            setupRecognition();
        }
        if (recognition) {
            try {
                if (recognitionActive) recognition.stop();
                else recognition.start();
            } catch (error) {
                setStatus(`Không mở được micro: ${error.message}`, true);
            }
        }
    });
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
                setStatus(
                    'Tin cậy workspace trong VS Code để bắt đầu chat.',
                    true,
                );
            else if (!workspaceSelect.value)
                setStatus('Mở một workspace để bắt đầu chat.');
            else setStatus('');
            updateSelection();
            return;
        }
        if (
            message.type === 'activate-session' &&
            Object.hasOwn(providerDetails, message.provider) &&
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
            if (pendingModelSelection?.provider === message.provider) {
                selectedModel = pendingModelSelection.value;
                pendingModelSelection = undefined;
                vscode.postMessage({
                    type: 'set-option',
                    name: 'model',
                    value: selectedModel,
                    provider: message.provider,
                    workspaceId: message.workspaceId,
                });
            } else {
                selectedModel = message.model ?? '';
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
            Object.hasOwn(modelsByProvider, message.provider)
        ) {
            modelsByProvider[message.provider] = (message.models ?? []).filter(
                (model) =>
                    model &&
                    typeof model.value === 'string' &&
                    typeof model.label === 'string',
            );
            renderModelPicker();
            return;
        }
        if (message.type === 'model-favorites') {
            favorites = Array.isArray(message.favorites)
                ? message.favorites.filter((item) => typeof item === 'string')
                : [];
            renderModelPicker();
            return;
        }
        if (
            message.type === 'attachments' &&
            message.workspaceId === workspaceSelect.value
        ) {
            renderAttachments(
                Array.isArray(message.items) ? message.items : [],
            );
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
                message.resumed
                    ? 'Đang tiếp tục phiên đã lưu…'
                    : 'Đang suy nghĩ…',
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
        if (
            message.type === 'turn-finished' &&
            message.id === activeRequestId
        ) {
            setStatus('');
            if (voiceReply) speak(lastAnswer);
            finishRequest(message.id);
            return;
        }
        if (
            message.type === 'turn-cancelled' &&
            message.id === activeRequestId
        ) {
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
})();
