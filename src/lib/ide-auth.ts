import { translateError } from '@/lib/i18n';
import type { Profile } from '@/lib/ide-profiles';
import { invoke } from '@/lib/invoke';

export type GithubAccount = {
    login: string;
    active: boolean;
};

export type AuthProvider =
    'claude' | 'codex' | 'gemini' | 'antigravity' | 'github';

/** Sign-in state of one tool, read from the tool itself. */
export type AuthStatus = {
    provider: AuthProvider;
    installed: boolean;
    loggedIn: boolean;
    account: string | null;
    /** Label and value rows for the detail table; never tokens or keys. */
    details: { label: string; value: string }[];
};

/** Public profile of the signed-in GitHub account, read by the backend through `gh`. */
export type GithubProfile = {
    login: string;
    /** Display name; empty when the account has none. */
    name: string;
    /** Public email; empty when kept private. */
    email: string;
    /** Avatar as an image data URL; empty when it could not be downloaded. */
    avatar: string;
};

/** One limit of the plan, as `/usage` of the CLI reports it. */
export type LimitUsage = {
    label: string;
    percent: number;
    resets: string | null;
};

export type LimitCli = 'claude' | 'codex';

export type QuotaRingCli = LimitCli | 'antigravity';

export type CliAccount = {
    profile: Profile;
    status: AuthStatus | null;
    limits: LimitUsage[] | null;
    available: boolean;
};

type RetryCandidate = {
    action: 'switch' | 'retry';
    expectedActive: number;
    selected: number;
    tried: number[];
};

export type CliAvailability = {
    claude: boolean;
    codex: boolean;
    antigravity: boolean;
    limits: Record<QuotaRingCli, LimitUsage[] | null>;
    fallback: LimitCli | null;
    quotaFallback: LimitCli | null;
    defaultCli: string;
    defaultChanged: boolean;
};

/** The detail labels come from the backend as keys. */
function translated(status: AuthStatus): AuthStatus {
    return {
        ...status,
        details: status.details.map((row) => ({
            ...row,
            label: translateError(row.label),
        })),
    };
}

export const ideAuth = {
    accounts: (
        cli: AuthProvider | null,
        includeLimits: boolean,
        alternativesOnly = false,
    ) =>
        invoke<CliAccount[]>('cli_accounts', {
            cli,
            includeLimits,
            alternativesOnly,
        }).then((accounts) =>
            accounts.map((account) => ({
                ...account,
                status: account.status && translated(account.status),
            })),
        ),
    retryCandidate: (request: {
        cli: QuotaRingCli;
        error: string;
        tried: number[];
        hasRelay: boolean;
        hasToolsOrFollowups: boolean;
    }) => invoke<RetryCandidate | null>('cli_retry_candidate', request),
    applyCandidate: (
        cli: QuotaRingCli,
        { expectedActive, selected }: RetryCandidate,
    ) =>
        invoke<boolean>('cli_apply_candidate', {
            cli,
            expectedActive,
            selected,
        }),
    availability: () => invoke<CliAvailability>('cli_availability'),
    /** Sign-in state of every tool; the AI CLIs are read under their active account. */
    status: () =>
        invoke<AuthStatus[]>('auth_status').then((all) => all.map(translated)),
    /** Sign-in state of an AI CLI under one of its accounts. */
    statusProfile: (provider: AuthProvider, profile: number) =>
        invoke<AuthStatus>('auth_status_profile', { provider, profile }).then(
            translated,
        ),
    /** Plan limits of a Claude account from the CLI's own `/usage`; null when unreadable. Slow: not for polling. */
    claudeUsage: (profile: number) =>
        invoke<LimitUsage[] | null>('claude_usage_profile', { profile }),
    /** Current account rate limits reported by Codex app-server. */
    codexUsage: (profile: number) =>
        invoke<LimitUsage[] | null>('codex_usage_profile', { profile }),
    /** Profile of the GitHub account `gh` is signed in with (login, name, email, avatar). */
    githubProfile: () => invoke<GithubProfile>('github_profile'),
    githubAccounts: () => invoke<GithubAccount[]>('github_accounts'),
    switchGithubAccount: (login: string) =>
        invoke<void>('github_switch_account', { login }),
    addToken: (provider: AuthProvider, name: string, token: string) =>
        invoke<void>('auth_add_token', { provider, name, token }),
    /** Starts the tool's own login (opens the browser); GitHub resolves with the one-time code to type there, Antigravity with its sign-in URL (then asks for the code through `submitCode`). */
    login: (provider: AuthProvider, profile?: number) =>
        invoke<string | null>('auth_login', { provider, profile }),
    /** Gives the tool's login the authorization code its sign-in page showed (Antigravity); rejects when the code is refused. */
    submitCode: (
        provider: AuthProvider,
        profile: number | undefined,
        code: string,
    ) => invoke<void>('auth_submit_code', { provider, profile, code }),
    /** Stops a login that waits for its code. */
    cancelLogin: (provider: AuthProvider, profile?: number) =>
        invoke<void>('auth_cancel_login', { provider, profile }),
    /** Signs the tool out with its own logout command. */
    logout: (provider: AuthProvider, profile?: number) =>
        invoke<void>('auth_logout', { provider, profile }),
};
