import { Bot } from 'lucide-react';
import {
    IconSelect,
    SettingsCard,
    SettingsRow,
} from '@/components/shell/settings-tabs/settings-layout';
import { t } from '@/lib/i18n';
import type { ChatSettings } from '@/lib/ide-settings';

/** Chat settings for choosing the CLI used by new conversations. */
export function GeneralTab({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    return (
        <SettingsCard>
            <SettingsRow
                label={t('advanced_tab.default_cli')}
                hint={t('advanced_tab.default_cli_hint')}
                htmlFor="settings-default-cli"
            >
                <IconSelect
                    id="settings-default-cli"
                    icon={Bot}
                    value={settings.defaultCli || 'claude'}
                    onChange={(value) =>
                        onChange({
                            ...settings,
                            defaultCli: value === 'codex' ? 'codex' : 'claude',
                        })
                    }
                >
                    <option value="claude">Claude</option>
                    <option value="codex">Codex</option>
                </IconSelect>
            </SettingsRow>
        </SettingsCard>
    );
}
