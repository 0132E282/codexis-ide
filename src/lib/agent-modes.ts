import type { AgentCli } from '@/lib/ide';

export type ModeOption = {
    value: string;
    label: string;
    hint: string;
    recommended?: boolean;
    dangerous?: boolean;
};

export const MODES: Record<AgentCli, ModeOption[]> = {
    claude: [
        {
            value: 'manual',
            label: 'cli_options.ask_each_time',
            hint: 'cli_options.ask_before_every_action',
        },
        {
            value: 'acceptEdits',
            label: 'cli_options.auto_edit_files',
            hint: 'cli_options.automatically_accept_every_file',
        },
        { value: 'plan', label: 'Plan', hint: 'cli_options.plan_only_do_not' },
        {
            value: 'bypassPermissions',
            label: 'cli_options.bypass_permissions',
            hint: 'cli_options.accepts_all_permissions',
            dangerous: true,
        },
    ],
    codex: [
        {
            value: 'read-only',
            label: 'cli_options.read_only',
            hint: 'cli_options.codex_read_only_hint',
        },
        {
            value: 'workspace-write',
            label: 'cli_options.workspace_write',
            hint: 'cli_options.codex_workspace_write_hint',
        },
        {
            value: 'approve-for-me',
            label: 'cli_options.approve_for_me',
            hint: 'cli_options.codex_approve_for_me_hint',
        },
        {
            value: 'bypassPermissions',
            label: 'cli_options.bypass_permissions',
            hint: 'cli_options.codex_bypass_hint',
            dangerous: true,
        },
    ],
    ollama: [],
    openclaw: [],
    antigravity: [
        {
            value: 'default',
            label: 'cli_options.cli_default',
            hint: 'cli_options.cli_default_hint',
        },
        {
            value: 'auto',
            label: 'Auto',
            hint: 'cli_options.antigravity_auto_hint',
        },
        {
            value: 'accept-edits',
            label: 'cli_options.auto_edit_files',
            hint: 'cli_options.antigravity_accept_edits_hint',
        },
        {
            value: 'plan',
            label: 'Plan',
            hint: 'cli_options.antigravity_plan_hint',
        },
        {
            value: 'bypassPermissions',
            label: 'cli_options.bypass_permissions',
            hint: 'cli_options.accepts_all_permissions',
            dangerous: true,
        },
    ],
};

export const DEFAULT_MODES: Record<AgentCli, string> = {
    claude: 'manual',
    codex: 'workspace-write',
    ollama: 'default',
    antigravity: 'default',
    openclaw: 'default',
};

const STORAGE_KEY = 'codexis.agent-modes';
const AGENT_CLIS = Object.keys(DEFAULT_MODES) as AgentCli[];

export function readAgentModes(): Record<AgentCli, string> {
    try {
        const saved: unknown = JSON.parse(
            window.localStorage.getItem(STORAGE_KEY) ?? '{}',
        );
        const modes = { ...DEFAULT_MODES };

        if (typeof saved !== 'object' || saved === null) {
            return modes;
        }

        for (const cli of AGENT_CLIS) {
            const candidate = (saved as Record<string, unknown>)[cli];

            if (
                typeof candidate === 'string' &&
                MODES[cli].some((option) => option.value === candidate)
            ) {
                modes[cli] = candidate;
            }
        }

        return modes;
    } catch {
        return { ...DEFAULT_MODES };
    }
}

export function saveAgentModes(modes: Record<AgentCli, string>) {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(modes));
    } catch {
        // * If storage is blocked, the selection still applies until the app closes.
    }
}
