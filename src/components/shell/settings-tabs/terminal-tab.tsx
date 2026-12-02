import { GitBranch, Type } from 'lucide-react';
import {
    IconSelect,
    SettingsCard,
    SettingsRow,
} from '@/components/shell/settings-tabs/settings-layout';
import { t } from '@/lib/i18n';
import type { ChatSettings } from '@/lib/ide-settings';

const TERMINAL_FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24];

/** Settings section "Terminal": the text size of the terminal panels. */
export function TerminalTab({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    return (
        <SettingsCard>
            <SettingsRow
                label={t('advanced_tab.terminal_font_size')}
                hint={t('advanced_tab.terminal_font_size_hint')}
                htmlFor="settings-terminal-font-size"
            >
                <IconSelect
                    id="settings-terminal-font-size"
                    icon={Type}
                    value={String(settings.terminalFontSize)}
                    onChange={(value) =>
                        onChange({
                            ...settings,
                            terminalFontSize: Number(value),
                        })
                    }
                >
                    {TERMINAL_FONT_SIZES.map((size) => (
                        <option key={size} value={size}>
                            {size} pt
                        </option>
                    ))}
                </IconSelect>
            </SettingsRow>
        </SettingsCard>
    );
}

/** Settings section "Version Control": whether new chats start in their own Git worktree. */
export function VersionControlTab({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    return (
        <SettingsCard>
            <SettingsRow
                label={t('advanced_tab.default_worktree')}
                hint={t('advanced_tab.default_worktree_hint')}
                htmlFor="settings-default-worktree"
            >
                <IconSelect
                    id="settings-default-worktree"
                    icon={GitBranch}
                    value={settings.defaultWorktree ? 'on' : 'off'}
                    onChange={(value) =>
                        onChange({
                            ...settings,
                            defaultWorktree: value === 'on',
                        })
                    }
                >
                    <option value="off">
                        {t('advanced_tab.default_worktree_off')}
                    </option>
                    <option value="on">
                        {t('advanced_tab.default_worktree_on')}
                    </option>
                </IconSelect>
            </SettingsRow>
        </SettingsCard>
    );
}
