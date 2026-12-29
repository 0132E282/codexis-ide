import { FolderGit2, MonitorPlay } from 'lucide-react';
import { t } from '@/lib/i18n';
import type { ChatSettings } from '@/lib/ide-settings';
import { ideTools, type McpServer } from '@/lib/ide-tools';
import { ConnectionsSection } from './connections/connections-section';
import { IconSelect, SettingsCard, SettingsRow } from './settings-layout';
import { SourceCell, ToolTable, type ToolColumn } from './tool-table';

const columns: ToolColumn<McpServer>[] = [
    {
        header: 'common.name',
        cell: (row) => <span className="font-medium">{row.name}</span>,
    },
    { header: 'common.type', cell: (row) => row.kind },
    {
        header: 'mcp_tab.command_url',
        grow: true,
        cell: (row) => (
            <span className="break-all font-mono text-xs">
                {row.target || '—'}
            </span>
        ),
    },
    {
        header: 'common.source',
        clamp: false,
        cell: (row, detail) => (
            <SourceCell compact={!detail} scope={row.scope} path={row.path} />
        ),
    },
];
const name = (row: McpServer) => row.name;

export function McpTab({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    return (
        <div className="flex flex-col gap-4">
            <SettingsCard>
                <SettingsRow
                    label={t('mcp_tab.claude_playwright')}
                    hint={t('mcp_tab.claude_playwright_hint')}
                    htmlFor="settings-claude-playwright-mcp"
                >
                    <IconSelect
                        id="settings-claude-playwright-mcp"
                        icon={MonitorPlay}
                        value={settings.claudePlaywrightMcp ? 'on' : 'off'}
                        onChange={(value) =>
                            onChange({
                                ...settings,
                                claudePlaywrightMcp: value === 'on',
                            })
                        }
                    >
                        <option value="off">
                            {t('mcp_tab.claude_playwright_off')}
                        </option>
                        <option value="on">
                            {t('mcp_tab.claude_playwright_on')}
                        </option>
                    </IconSelect>
                </SettingsRow>
                <SettingsRow
                    label={t('mcp_tab.claude_ide')}
                    hint={t('mcp_tab.claude_ide_hint')}
                    htmlFor="settings-claude-ide-mcp"
                >
                    <IconSelect
                        id="settings-claude-ide-mcp"
                        icon={FolderGit2}
                        value={settings.claudeIdeMcp ? 'on' : 'off'}
                        onChange={(value) =>
                            onChange({
                                ...settings,
                                claudeIdeMcp: value === 'on',
                            })
                        }
                    >
                        <option value="off">
                            {t('mcp_tab.claude_playwright_off')}
                        </option>
                        <option value="on">
                            {t('mcp_tab.claude_playwright_on')}
                        </option>
                    </IconSelect>
                </SettingsRow>
            </SettingsCard>
            <ConnectionsSection />
            <ToolTable
                load={ideTools.mcp}
                columns={columns}
                name={name}
                emptyText={'mcp_tab.no_mcp_servers_configured'}
            />
        </div>
    );
}
