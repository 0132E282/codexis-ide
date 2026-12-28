import {
    AntigravityIcon,
    ClaudeIcon,
    CodexIcon,
    OllamaIcon,
    OpenClawIcon,
} from '@/icons';
import type { AgentCli } from '@/lib/ide';

export { DEFAULT_MODES, MODES } from '@/lib/agent-modes';
export type { ModeOption } from '@/lib/agent-modes';

export const CLI_ICONS = {
    claude: ClaudeIcon,
    codex: CodexIcon,
    ollama: OllamaIcon,
    antigravity: AntigravityIcon,
    openclaw: OpenClawIcon,
};

export const CLIS: { value: AgentCli; label: string; vendor: string }[] = [
    { value: 'claude', label: 'Claude', vendor: 'anthropic' },
    { value: 'codex', label: 'ChatGPT', vendor: 'openai' },
    { value: 'ollama', label: 'Ollama', vendor: 'local' },
    { value: 'antigravity', label: 'Antigravity', vendor: 'google' },
    { value: 'openclaw', label: 'OpenClaw', vendor: 'openclaw' },
];

export const MODELS: Record<
    AgentCli,
    { value: string | null; label: string }[]
> = {
    claude: [
        { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
        { value: 'claude-opus-5-5', label: 'Opus 5.5' },
        { value: 'claude-haiku-5-5', label: 'Haiku 5.5' },
    ],
    codex: [
        { value: 'gpt-5', label: 'GPT-5' },
        { value: 'gpt-5-codex', label: 'GPT-5 Codex' },
    ],
    ollama: [],
    antigravity: [],
    openclaw: [{ value: null, label: 'OpenClaw' }],
};
