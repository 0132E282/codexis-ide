import type { AgentCli } from '@/lib/ide';

/** API price of one model family, in USD per million tokens. */
export type ModelPrice = {
    family: string;
    input: number;
    output: number;
    cacheWrite: number;
    cacheRead: number;
};

/** Largest price per million tokens the settings accept (the same limit as the backend). */
export const MAX_PRICE_PER_MILLION = 10_000;

/**
 * Reference API prices per million tokens in USD, as published by Anthropic, OpenAI and Google and last checked on 2026-12-01 (Gemini at the up-to-200K-token prompt tier).
 * They are reference values to verify, not an authoritative price list: the person can edit them in the settings.
 * Cache writes use the 5-minute rate (Anthropic: 1.25 × input; OpenAI does not charge extra for writes).
 * Keep in step with `DEFAULT_MODEL_PRICES` in `src-tauri/src/settings.rs`.
 */
export const DEFAULT_MODEL_PRICES: ModelPrice[] = [
    {
        family: 'claude-opus',
        input: 5,
        output: 25,
        cacheWrite: 6.25,
        cacheRead: 0.5,
    },
    {
        family: 'claude-opus-legacy',
        input: 15,
        output: 75,
        cacheWrite: 18.75,
        cacheRead: 1.5,
    },
    {
        family: 'claude-sonnet',
        input: 3,
        output: 15,
        cacheWrite: 3.75,
        cacheRead: 0.3,
    },
    {
        family: 'claude-haiku',
        input: 1,
        output: 5,
        cacheWrite: 1.25,
        cacheRead: 0.1,
    },
    {
        family: 'claude-haiku-legacy',
        input: 0.8,
        output: 4,
        cacheWrite: 1,
        cacheRead: 0.08,
    },
    {
        family: 'gpt-5',
        input: 1.25,
        output: 10,
        cacheWrite: 1.25,
        cacheRead: 0.125,
    },
    {
        family: 'gpt-5-mini',
        input: 0.25,
        output: 2,
        cacheWrite: 0.25,
        cacheRead: 0.025,
    },
    {
        family: 'gpt-5-nano',
        input: 0.05,
        output: 0.4,
        cacheWrite: 0.05,
        cacheRead: 0.005,
    },
    { family: 'gpt-4.1', input: 2, output: 8, cacheWrite: 2, cacheRead: 0.5 },
    {
        family: 'gpt-4o',
        input: 2.5,
        output: 10,
        cacheWrite: 2.5,
        cacheRead: 1.25,
    },
    {
        family: 'gpt-4o-mini',
        input: 0.15,
        output: 0.6,
        cacheWrite: 0.15,
        cacheRead: 0.075,
    },
    { family: 'o3', input: 2, output: 8, cacheWrite: 2, cacheRead: 0.5 },
    {
        family: 'o4-mini',
        input: 1.1,
        output: 4.4,
        cacheWrite: 1.1,
        cacheRead: 0.275,
    },
    { family: 'o1', input: 15, output: 60, cacheWrite: 15, cacheRead: 7.5 },
    {
        family: 'gemini-3-pro',
        input: 2,
        output: 12,
        cacheWrite: 2,
        cacheRead: 0.2,
    },
    {
        family: 'gemini-2.5-pro',
        input: 1.25,
        output: 10,
        cacheWrite: 1.25,
        cacheRead: 0.31,
    },
    {
        family: 'gemini-2.5-flash',
        input: 0.3,
        output: 2.5,
        cacheWrite: 0.3,
        cacheRead: 0.075,
    },
    {
        family: 'gemini-2.5-flash-lite',
        input: 0.1,
        output: 0.4,
        cacheWrite: 0.1,
        cacheRead: 0.025,
    },
];

/** Readable names of the families, for the settings table. */
export const MODEL_FAMILY_LABELS: Record<string, string> = {
    'claude-opus': 'Claude Opus 4.5+',
    'claude-opus-legacy': 'Claude Opus 3 – 4.1',
    'claude-sonnet': 'Claude Sonnet',
    'claude-haiku': 'Claude Haiku 4.5+',
    'claude-haiku-legacy': 'Claude Haiku 3 – 3.5',
    'gpt-5': 'GPT-5 / Codex',
    'gpt-5-mini': 'GPT-5 mini',
    'gpt-5-nano': 'GPT-5 nano',
    'gpt-4.1': 'GPT-4.1',
    'gpt-4o': 'GPT-4o',
    'gpt-4o-mini': 'GPT-4o mini',
    o3: 'o3',
    'o4-mini': 'o4-mini',
    o1: 'o1',
    'gemini-3-pro': 'Gemini 3 Pro',
    'gemini-2.5-pro': 'Gemini 2.5 Pro',
    'gemini-2.5-flash': 'Gemini 2.5 Flash',
    'gemini-2.5-flash-lite': 'Gemini 2.5 Flash-Lite',
};

const isPrice = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_PRICE_PER_MILLION;

/** The full table in the built-in order: a valid saved row is kept, a missing or broken one gets the built-in price. */
export function sanitizeModelPrices(saved: unknown): ModelPrice[] {
    const rows = Array.isArray(saved) ? (saved as Partial<ModelPrice>[]) : [];

    return DEFAULT_MODEL_PRICES.map((fallback) => {
        const row = rows.find(
            (candidate) =>
                candidate !== null &&
                typeof candidate === 'object' &&
                candidate.family === fallback.family,
        );

        return row !== undefined &&
            isPrice(row.input) &&
            isPrice(row.output) &&
            isPrice(row.cacheWrite) &&
            isPrice(row.cacheRead)
            ? {
                  family: fallback.family,
                  input: row.input,
                  output: row.output,
                  cacheWrite: row.cacheWrite,
                  cacheRead: row.cacheRead,
              }
            : { ...fallback };
    });
}

/** Model versions whose price is known; anything else of a family is priced by its nearest family and marked as assumed. */
const KNOWN_FAMILIES: { family: string; pattern: RegExp }[] = [
    {
        family: 'claude-opus-legacy',
        pattern: /opus-4-1|opus-4-\d{8}|opus-4$|3-opus|opus-3/,
    },
    { family: 'claude-opus', pattern: /opus-4-5/ },
    {
        family: 'claude-sonnet',
        pattern:
            /sonnet-4-5|sonnet-4-\d{8}|sonnet-4$|3-[57]-sonnet|sonnet-3-[57]/,
    },
    { family: 'claude-haiku', pattern: /haiku-4-5/ },
    {
        family: 'claude-haiku-legacy',
        pattern: /3-5-haiku|haiku-3-5|3-haiku|haiku-3/,
    },
    { family: 'gpt-5-nano', pattern: /^gpt-5(\.1)?-nano/ },
    { family: 'gpt-5-mini', pattern: /^gpt-5(\.1)?(-codex)?-mini|^codex-mini/ },
    {
        family: 'gpt-5',
        pattern: /^gpt-5(\.1)?(-codex(-max)?)?(-\d{4}-\d{2}-\d{2})?$/,
    },
    { family: 'gpt-4.1', pattern: /^gpt-4\.1(-\d{4}-\d{2}-\d{2})?$/ },
    { family: 'gpt-4o-mini', pattern: /^gpt-4o-mini/ },
    { family: 'gpt-4o', pattern: /^gpt-4o(-\d{4}-\d{2}-\d{2})?$/ },
    { family: 'o4-mini', pattern: /^o4-mini/ },
    { family: 'o3', pattern: /^o3(-\d{4}-\d{2}-\d{2})?$/ },
    { family: 'o1', pattern: /^o1(-\d{4}-\d{2}-\d{2})?$/ },
    { family: 'gemini-2.5-flash-lite', pattern: /gemini-2\.5-flash-lite/ },
    { family: 'gemini-2.5-flash', pattern: /gemini-2\.5-flash/ },
    { family: 'gemini-2.5-pro', pattern: /gemini-2\.5-pro/ },
    { family: 'gemini-3-pro', pattern: /gemini-3(\.0)?-pro/ },
];

/** The nearest family of a model that is not in the known list. */
const NEAREST_FAMILIES: { family: string; pattern: RegExp }[] = [
    { family: 'gemini-2.5-flash-lite', pattern: /gemini.*flash-lite/ },
    { family: 'gemini-2.5-flash', pattern: /gemini.*flash/ },
    { family: 'gemini-3-pro', pattern: /gemini/ },
    { family: 'claude-opus', pattern: /opus/ },
    { family: 'claude-haiku', pattern: /haiku/ },
    { family: 'claude-sonnet', pattern: /sonnet|^claude/ },
    { family: 'gpt-5-nano', pattern: /nano/ },
    { family: 'gpt-5-mini', pattern: /mini/ },
    { family: 'gpt-5', pattern: /^(gpt|o\d|codex)/ },
];

/** Family the CLI's own default model is priced at when a turn names no model. */
const CLI_DEFAULT_FAMILIES: Partial<Record<AgentCli, string>> = {
    claude: 'claude-sonnet',
    codex: 'gpt-5',
    // * Antigravity runs Gemini; a turn with no model or an unknown one is priced as Gemini Pro.
    antigravity: 'gemini-3-pro',
};

/** How the tokens of one CLI and model are priced. */
export type Pricing =
    /** Priced at `price`; `assumed` when the family was guessed (unknown version, no model named). */
    | { kind: 'priced'; price: ModelPrice; assumed: boolean }
    /** Runs on this machine, costs nothing (Ollama). */
    | { kind: 'free' }
    /** No known price (a model of no known family on a CLI without a default); left out of the totals. */
    | { kind: 'unpriced' };

export function resolvePricing(
    cli: AgentCli,
    model: string | null,
    prices: ModelPrice[],
): Pricing {
    if (cli === 'ollama') {
        return { kind: 'free' };
    }

    const byFamily = (family: string | undefined) =>
        family === undefined
            ? undefined
            : prices.find((price) => price.family === family);
    const name = (model ?? '').trim().toLowerCase();
    const known = KNOWN_FAMILIES.find((entry) => entry.pattern.test(name));
    const nearest = NEAREST_FAMILIES.find((entry) => entry.pattern.test(name));
    const knownPrice = name === '' ? undefined : byFamily(known?.family);

    if (knownPrice !== undefined) {
        return { kind: 'priced', price: knownPrice, assumed: false };
    }

    const guessed =
        (name === '' ? undefined : byFamily(nearest?.family)) ??
        byFamily(CLI_DEFAULT_FAMILIES[cli]);

    return guessed === undefined
        ? { kind: 'unpriced' }
        : { kind: 'priced', price: guessed, assumed: true };
}

/** Token counts of one group of requests. */
export type TokenCounts = {
    input: number;
    cacheWrite: number;
    cacheRead: number;
    output: number;
};

/** USD at API rates. */
export const costOf = (tokens: TokenCounts, price: ModelPrice): number =>
    (tokens.input * price.input +
        tokens.cacheWrite * price.cacheWrite +
        tokens.cacheRead * price.cacheRead +
        tokens.output * price.output) /
    1_000_000;

/** USD the prompt cache saved: cached tokens at the input price minus what they cost as cache reads. */
export const cacheSavingsOf = (cacheRead: number, price: ModelPrice): number =>
    (cacheRead * Math.max(0, price.input - price.cacheRead)) / 1_000_000;
