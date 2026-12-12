export function createChatRenderer({
    document,
    messages,
    emptyState,
    assistantMessages,
    defaultEmptyStateText,
    providerSelect,
    setLastAnswer,
    sessionTabs,
    vscode,
}) {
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
        setLastAnswer('');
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
            if (item.role === 'assistant') setLastAnswer(item.text);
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

    return {
        renderSessionTabs,
        addMessage,
        renderSessionHistory,
        createAssistantMessage,
        appendAssistantDelta,
        upsertToolEvent,
    };
}
