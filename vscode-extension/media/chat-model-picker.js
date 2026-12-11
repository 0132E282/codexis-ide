export function createModelPicker({
    document,
    vscode,
    state,
    providerSelect,
    workspaceSelect,
    modelPickerTrigger,
    modelPicker,
    providerTabs,
    modelList,
    selectedModelLabel,
    selectedProviderIcon,
    updateSelection,
}) {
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

    function getModelChoices() {
        return ['codex', 'claude'].flatMap((provider) => [
            { provider, value: '', label: 'Mặc định' },
            ...state.modelsByProvider[provider]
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
                choice.value === state.selectedModel,
        );
        selectedProviderIcon.replaceChildren(
            createProviderIcon(currentProvider),
        );
        selectedModelLabel.textContent =
            currentChoice?.label ?? (state.selectedModel || 'Mặc định');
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
                String(state.activeModelTab === tab.id),
            );
            button.title = tab.label;
            button.setAttribute('aria-label', tab.label);
            if (tab.iconProvider) {
                button.append(createProviderIcon(tab.iconProvider));
            } else {
                button.textContent = tab.icon;
            }
            button.addEventListener('click', () => {
                state.activeModelTab = tab.id;
                renderModelPicker();
            });
            providerTabs.append(button);
        }
        const query = state.modelQuery.trim().toLocaleLowerCase();
        const choices = getModelChoices().filter((choice) => {
            const matchesTab =
                state.activeModelTab === 'favorites'
                    ? state.favorites.includes(modelKey(choice))
                    : choice.provider === state.activeModelTab;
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
                state.activeModelTab === 'favorites'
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
                choice.value === state.selectedModel;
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
                state.selectedModel = choice.value;
                const workspaceId = workspaceSelect.value;
                if (workspaceId) {
                    state.pendingModelSelection = undefined;
                    vscode.postMessage({
                        type: 'set-option',
                        name: 'model',
                        value: state.selectedModel,
                        provider: choice.provider,
                        workspaceId,
                    });
                } else {
                    state.pendingModelSelection = {
                        provider: choice.provider,
                        value: state.selectedModel,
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
            const isFavorite = state.favorites.includes(modelKey(choice));
            favorite.textContent = isFavorite ? '★' : '☆';
            favorite.setAttribute(
                'aria-label',
                `${isFavorite ? 'Bỏ' : 'Thêm'} ${choice.label} ${isFavorite ? 'khỏi' : 'vào'} yêu thích`,
            );
            favorite.setAttribute('aria-pressed', String(isFavorite));
            favorite.addEventListener('click', () => {
                const key = modelKey(choice);
                state.favorites = isFavorite
                    ? state.favorites.filter((item) => item !== key)
                    : [...state.favorites, key];
                vscode.postMessage({
                    type: 'set-model-favorites',
                    favorites: state.favorites,
                });
                renderModelPicker();
            });
            row.append(choose, favorite);
            modelList.append(row);
        }
    }

    return { renderModelPicker };
}
