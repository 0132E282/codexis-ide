export function createModePicker({
    modeSelect,
    modeIconButton,
    modeMenuTrigger,
    modeMenu,
    modeMenuLabel,
    modeMenuOptions,
}) {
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

    return { updateModePicker, toggleModeMenu, closeModeMenu };
}
