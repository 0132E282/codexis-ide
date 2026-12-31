import { invoke } from '@/lib/invoke';
import {
    DEFAULT_MODEL_PRICES,
    sanitizeModelPrices,
    type ModelPrice,
} from '@/lib/model-pricing';

/** Chat settings ("Cài đặt chat"): persona and advanced options. */
export type ChatSettings = {
    /** Data URL of the assistant picture; empty = default avatar. */
    avatar: string;
    /** What the AI calls the person. */
    userName: string;
    assistantName: string;
    /** Device voice that reads answers; empty = system default. */
    voice: string;
    customInstructions: string;
    /** Empty = ask each time. */
    defaultCli: '' | 'claude' | 'codex' | 'antigravity';
    claudeModel: string;
    codexModel: string;
    /** Subscription plan of each CLI, shown in the statistics; empty = not chosen. */
    claudePlan: string;
    codexPlan: string;
    /** On a limit error the chat moves on to the next CLI of `fallbackOrder`. */
    fallbackEnabled: boolean;
    /** CLIs in the order they are tried. */
    fallbackOrder: ('claude' | 'codex')[];
    /** Language of the interface; empty = not chosen yet. */
    language: '' | 'vi' | 'en';
    /** Look of the interface; empty = follow the system. */
    appearance: '' | 'system' | 'light' | 'dark';
    /** Colors of the code in the editor; empty = follow the interface. */
    codeColors:
        '' | 'auto' | 'light' | 'dark' | 'light-colorblind' | 'dark-colorblind';
    /** Who reads answers aloud: system, local VieNeu-TTS or OpenAI. */
    voiceEngine: 'system' | 'vieneu' | 'openai';
    /** Loopback address of the VieNeu-TTS server. */
    vieneuUrl: string;
    /** VieNeu-TTS voice id; empty = the server's default. */
    vieneuVoice: string;
    /** OpenAI Realtime voice id. */
    openaiVoice: OpenAiSpeechVoice;
    /** Reading speed in percent (80 to 125). */
    voiceRate: number;
    /** Also save the plans the AI writes in the chat as files in the project (off: nothing is written to the project). */
    savePlansToProject: boolean;
    /** Folder of the saved plans, relative to the project and inside it. */
    plansDir: string;
    /** Warn when the data of the IDE (logs, pictures, plans, history) grows big. */
    storageWarnings: boolean;
    /** The storage warning limits are multiplied by this (1 to 100). */
    storageWarnMultiplier: number;
    /** Terminal text size in points (10–24). */
    terminalFontSize: number;
    /** Whether new chats should start in an isolated Git worktree. */
    defaultWorktree: boolean;
    /** Font family of the code editor; empty = the system monospace font. */
    editorFontFamily: EditorFontFamily | '';
    /** Code editor font size in pixels (10–32). */
    editorFontSize: number;
    /** Code editor line height as a multiple of the font size (1.00–2.50). */
    editorLineHeight: number;
    /** Code editor letter spacing in pixels (−1.0–5.0). */
    editorLetterSpacing: number;
    /** Code editor font weight. */
    editorFontWeight: EditorFontWeight;
    /** Programming ligatures in the code editor. */
    editorLigatures: boolean;
    /** How Markdown is shown; empty = GitHub. */
    markdownStyle: MarkdownStyle | '';
    /** Id of the imported color theme in use; empty = none. */
    customTheme: string;
    /** API prices of the model families, used to estimate the cost of the logged tokens. */
    modelPrices: ModelPrice[];
    /** Show the Claude and Codex limit rings in the sidebar. */
    showQuotaRings: boolean;
    /** Chat turns of the Claude CLI may use the Playwright MCP server. */
    claudePlaywrightMcp: boolean;
    /** Chat turns of the Claude CLI may read project information through the IDE MCP server. */
    claudeIdeMcp: boolean;
    /** Chat turns of the Antigravity CLI may delegate work to subagents. */
    antigravitySubagents: boolean;
};

export const EDITOR_FONT_FAMILIES = [
    'system',
    'jetbrains-mono',
    'fira-code',
    'cascadia-code',
    'open-mono',
    'sf-mono',
    'menlo',
    'consolas',
] as const;
export type EditorFontFamily = (typeof EDITOR_FONT_FAMILIES)[number];

export const EDITOR_FONT_WEIGHTS = [300, 400, 500, 600, 700] as const;
export type EditorFontWeight = (typeof EDITOR_FONT_WEIGHTS)[number];

export const MARKDOWN_STYLES = ['github', 'compact', 'document'] as const;
export type MarkdownStyle = (typeof MARKDOWN_STYLES)[number];

export const MIN_EDITOR_FONT_SIZE = 10;
export const MAX_EDITOR_FONT_SIZE = 32;
export const MIN_EDITOR_LINE_HEIGHT = 1;
export const MAX_EDITOR_LINE_HEIGHT = 2.5;
export const EDITOR_LINE_HEIGHT_STEP = 0.05;
export const MIN_EDITOR_LETTER_SPACING = -1;
export const MAX_EDITOR_LETTER_SPACING = 5;
export const EDITOR_LETTER_SPACING_STEP = 0.1;
/** 13 px and 1.6 (21 px rows) are the look the editor always had. */
export const DEFAULT_EDITOR_FONT_SIZE = 13;
export const DEFAULT_EDITOR_LINE_HEIGHT = 1.6;
const THEME_ID = /^[0-9a-f]{16}$/;

export const DEFAULT_PLANS_DIR = 'docs/plans';

export const DEFAULT_VIENEU_URL = 'http://127.0.0.1:8000';
export const OPENAI_SPEECH_VOICES = [
    'alloy',
    'ash',
    'ballad',
    'coral',
    'echo',
    'sage',
    'shimmer',
    'verse',
    'marin',
    'cedar',
] as const;
export type OpenAiSpeechVoice = (typeof OPENAI_SPEECH_VOICES)[number];

export const MIN_VOICE_RATE = 80;
export const MAX_VOICE_RATE = 125;
export const MAX_NAME_LENGTH = 60;

export const defaultChatSettings: ChatSettings = {
    avatar: '',
    userName: '',
    assistantName: '',
    voice: '',
    customInstructions: '',
    defaultCli: '',
    claudeModel: '',
    codexModel: '',
    claudePlan: '',
    codexPlan: '',
    fallbackEnabled: false,
    fallbackOrder: ['claude', 'codex'],
    language: '',
    appearance: '',
    codeColors: '',
    voiceEngine: 'system',
    vieneuUrl: DEFAULT_VIENEU_URL,
    vieneuVoice: '',
    openaiVoice: 'alloy',
    voiceRate: 100,
    savePlansToProject: false,
    plansDir: DEFAULT_PLANS_DIR,
    storageWarnings: true,
    storageWarnMultiplier: 1,
    terminalFontSize: 12,
    defaultWorktree: false,
    editorFontFamily: '',
    editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
    editorLineHeight: DEFAULT_EDITOR_LINE_HEIGHT,
    editorLetterSpacing: 0,
    editorFontWeight: 400,
    editorLigatures: false,
    markdownStyle: '',
    customTheme: '',
    modelPrices: DEFAULT_MODEL_PRICES.map((price) => ({ ...price })),
    showQuotaRings: true,
    claudePlaywrightMcp: false,
    claudeIdeMcp: false,
    antigravitySubagents: true,
};

const inRange = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max;

const isOneOf = <Value>(
    values: readonly Value[],
    value: unknown,
): value is Value => values.includes(value as Value);

/** Plans each CLI can be marked with; the `value` is what is saved. */
export const CLI_PLANS = {
    claude: [
        { value: 'free', label: 'Free' },
        { value: 'pro', label: 'Pro' },
        { value: 'max5', label: 'Max 5x' },
        { value: 'max20', label: 'Max 20x' },
    ],
    codex: [
        { value: 'free', label: 'Free' },
        { value: 'plus', label: 'Plus' },
        { value: 'pro', label: 'Pro' },
    ],
} as const;

/** Settings saved before the speech fields existed come back with them empty. */
const withSpeechDefaults = (settings: ChatSettings): ChatSettings => ({
    ...settings,
    voiceEngine:
        settings.voiceEngine === 'vieneu' || settings.voiceEngine === 'openai'
            ? settings.voiceEngine
            : 'system',
    vieneuUrl: settings.vieneuUrl || DEFAULT_VIENEU_URL,
    openaiVoice: isOneOf(OPENAI_SPEECH_VOICES, settings.openaiVoice)
        ? settings.openaiVoice
        : 'alloy',
    voiceRate: settings.voiceRate || 100,
    savePlansToProject: settings.savePlansToProject === true,
    plansDir: settings.plansDir || DEFAULT_PLANS_DIR,
    storageWarnings: settings.storageWarnings !== false,
    storageWarnMultiplier: settings.storageWarnMultiplier || 1,
    terminalFontSize:
        Number.isInteger(settings.terminalFontSize) &&
        settings.terminalFontSize >= 10 &&
        settings.terminalFontSize <= 24
            ? settings.terminalFontSize
            : 12,
    defaultWorktree: settings.defaultWorktree === true,
    editorFontFamily: isOneOf(EDITOR_FONT_FAMILIES, settings.editorFontFamily)
        ? settings.editorFontFamily
        : '',
    editorFontSize:
        Number.isInteger(settings.editorFontSize) &&
        inRange(
            settings.editorFontSize,
            MIN_EDITOR_FONT_SIZE,
            MAX_EDITOR_FONT_SIZE,
        )
            ? settings.editorFontSize
            : DEFAULT_EDITOR_FONT_SIZE,
    editorLineHeight: inRange(
        settings.editorLineHeight,
        MIN_EDITOR_LINE_HEIGHT,
        MAX_EDITOR_LINE_HEIGHT,
    )
        ? settings.editorLineHeight
        : DEFAULT_EDITOR_LINE_HEIGHT,
    editorLetterSpacing: inRange(
        settings.editorLetterSpacing,
        MIN_EDITOR_LETTER_SPACING,
        MAX_EDITOR_LETTER_SPACING,
    )
        ? settings.editorLetterSpacing
        : 0,
    editorFontWeight: isOneOf(EDITOR_FONT_WEIGHTS, settings.editorFontWeight)
        ? settings.editorFontWeight
        : 400,
    editorLigatures: settings.editorLigatures === true,
    markdownStyle: isOneOf(MARKDOWN_STYLES, settings.markdownStyle)
        ? settings.markdownStyle
        : '',
    customTheme:
        typeof settings.customTheme === 'string' &&
        THEME_ID.test(settings.customTheme)
            ? settings.customTheme
            : '',
    modelPrices: sanitizeModelPrices(settings.modelPrices),
    showQuotaRings: settings.showQuotaRings !== false,
    claudePlaywrightMcp: settings.claudePlaywrightMcp === true,
    claudeIdeMcp: settings.claudeIdeMcp === true,
    antigravitySubagents: settings.antigravitySubagents !== false,
});

/** Raised on `window` after settings are saved, so a reader (the speech output) can pick the new ones up. */
export const SETTINGS_SAVED_EVENT = 'codexis-settings-saved';

export const ideSettings = {
    openPlansFolder: (root: string, path: string) =>
        invoke<void>('open_plans_folder', {
            root,
            path: path.trim() || DEFAULT_PLANS_DIR,
        }),
    get: async () =>
        withSpeechDefaults(await invoke<ChatSettings>('settings_get')),
    save: async (settings: ChatSettings) => {
        const saved = withSpeechDefaults(
            await invoke<ChatSettings>('settings_save', { settings }),
        );

        window.dispatchEvent(
            new CustomEvent(SETTINGS_SAVED_EVENT, { detail: saved }),
        );

        return saved;
    },
    /** Changes some settings in the settings file, leaving every other setting as it is. */
    update: async (changes: Partial<ChatSettings>) =>
        ideSettings.save({ ...(await ideSettings.get()), ...changes }),
};
