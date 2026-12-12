export const SESSION_PREFIX = 'codexis.chat.session';
export const SESSION_LIST_KEY = 'codexis.chat.sessions';
export const PENDING_SESSION_KEY = 'codexis.chat.pending-session';
export const PENDING_SESSION_TTL_MS = 5 * 60 * 1000;
export const MAX_PROMPT_BYTES = 200_000;
export const MAX_EVENT_LINE_CHARS = 2_000_000;
export const DELTA_FLUSH_INTERVAL_MS = 30;
export const MAX_STDERR_CHARS = 20_000;
export const MAX_TOOL_DETAIL_CHARS = 4_000;
export const MAX_ATTACHMENTS = 20;
export const MAX_SESSION_LOG_PATHS = 100;
export const PROVIDERS = new Set(['codex', 'claude']);
export const EXTRA_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];
export const DEFAULT_MODE = 'auto';
export const SUPPORTED_MODES = new Set([
    'auto',
    'read-only',
    'skip-permissions',
]);
export const CODEX_FALLBACK_MODELS = [
    { value: 'gpt-5', label: 'GPT-5' },
    { value: 'gpt-5-codex', label: 'GPT-5 Codex' },
];
export const CLAUDE_FALLBACK_MODELS = [
    { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
    { value: 'claude-opus-5-5', label: 'Opus 5.5' },
    { value: 'claude-haiku-5-5', label: 'Haiku 5.5' },
];
