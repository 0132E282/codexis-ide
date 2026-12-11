(() => {
    const vscode = acquireVsCodeApi();
    const accountValue = document.getElementById('account-value');
    const usageList = document.getElementById('usage-list');
    const sessionList = document.getElementById('session-list');
    let sessions = [];
    let provider = 'codex';
    let activeWorkspaceId = '';
    let activeEntryId = '';

    const codexIcon = document.body.dataset.codexIcon;
    const claudeIcon = document.body.dataset.claudeIcon;

    function setSectionOpen(button, isOpen) {
        const content = document.getElementById(button.dataset.toggle);
        button.setAttribute('aria-expanded', String(isOpen));
        button.querySelector('.chevron').textContent = isOpen ? '⌄' : '›';
        content.hidden = !isOpen;
    }

    function renderUsage(accountUsage) {
        accountValue.textContent = accountUsage
            ? accountUsage.email || 'Unavailable'
            : 'Loading…';
        usageList.replaceChildren();
        if (!accountUsage) {
            const loading = document.createElement('div');
            loading.className = 'muted';
            loading.textContent = 'Loading usage…';
            usageList.append(loading);
            return;
        }
        if (!accountUsage?.limits?.length) {
            const unavailable = document.createElement('div');
            unavailable.className = 'muted';
            unavailable.textContent = 'Usage unavailable';
            usageList.append(unavailable);
            return;
        }

        for (const limit of accountUsage.limits) {
            const item = document.createElement('div');
            const heading = document.createElement('div');
            heading.className = 'usage-heading';
            const label = document.createElement('span');
            label.textContent = limit.label;
            const percentage = document.createElement('span');
            percentage.textContent = `${limit.percent}%`;
            heading.append(label, percentage);
            const meter = document.createElement('progress');
            meter.className = 'meter';
            meter.max = 100;
            meter.value = limit.percent;
            meter.setAttribute(
                'aria-label',
                `${limit.label}: ${limit.percent}%`,
            );
            item.append(heading, meter);
            if (limit.resets) {
                const reset = document.createElement('div');
                reset.className = 'reset-label';
                reset.textContent = `Resets ${limit.resets}`;
                item.append(reset);
            }
            usageList.append(item);
        }
    }

    function renderSessions() {
        sessionList.replaceChildren();
        const visibleSessions = sessions.filter(
            (session) => session.workspaceId === activeWorkspaceId,
        );
        if (visibleSessions.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'No sessions yet';
            sessionList.append(empty);
            return;
        }

        for (const session of visibleSessions) {
            const button = document.createElement('button');
            button.className = 'session-row';
            button.type = 'button';
            button.title = `${session.title || 'Untitled'} · ${session.workspaceName} · ${session.provider}`;
            button.setAttribute(
                'aria-label',
                `Mở phiên ${session.title || 'Untitled'} trong ${session.workspaceName}`,
            );
            if (
                session.id === activeEntryId &&
                session.workspaceId === activeWorkspaceId &&
                session.provider === provider
            ) {
                button.classList.add('active');
            }
            const icon = document.createElement('img');
            icon.className = 'session-icon';
            icon.alt = '';
            icon.src = session.provider === 'codex' ? codexIcon : claudeIcon;
            const copy = document.createElement('span');
            copy.className = 'session-copy';
            const title = document.createElement('span');
            title.className = 'session-title';
            title.textContent = session.title || 'Untitled';
            const description = document.createElement('span');
            description.className = 'session-description';
            description.textContent = `${session.workspaceName} · ${session.provider === 'codex' ? 'Codex' : 'Claude'}`;
            copy.append(title, description);
            button.append(icon, copy);
            button.addEventListener('click', () => {
                vscode.postMessage({
                    type: 'select-session',
                    entryId: session.id,
                });
            });
            sessionList.append(button);
        }
    }

    for (const button of document.querySelectorAll('[data-toggle]')) {
        button.addEventListener('click', () => {
            setSectionOpen(
                button,
                button.getAttribute('aria-expanded') !== 'true',
            );
        });
    }

    document.getElementById('new-session').addEventListener('click', () => {
        vscode.postMessage({ type: 'new-session' });
    });
    document.getElementById('details').addEventListener('click', () => {
        usageList.replaceChildren();
        const loading = document.createElement('div');
        loading.className = 'muted';
        loading.textContent = 'Refreshing account usage…';
        usageList.append(loading);
        vscode.postMessage({ type: 'refresh-account' });
    });

    window.addEventListener('message', (event) => {
        const message = event.data;
        if (!message || typeof message !== 'object') return;
        if (message.type === 'sidebar-state') {
            sessions = Array.isArray(message.entries)
                ? message.entries.filter(
                      (entry) => entry && typeof entry.workspaceId === 'string',
                  )
                : [];
            provider = message.provider === 'claude' ? 'claude' : 'codex';
            activeWorkspaceId =
                typeof message.activeWorkspaceId === 'string'
                    ? message.activeWorkspaceId
                    : '';
            activeEntryId =
                typeof message.activeEntryId === 'string'
                    ? message.activeEntryId
                    : '';
            renderSessions();
            renderUsage(message.accountUsage);
        }
        if (message.type === 'account-usage') renderUsage(message.accountUsage);
    });

    vscode.postMessage({ type: 'ready' });
})();
