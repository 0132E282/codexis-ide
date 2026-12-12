import type { AgentCli } from '@/lib/ide';
import { invoke } from '@tauri-apps/api/core';

/** Usage of one CLI, as counted by the backend. */
export type CliUsage = {
    cli: AgentCli;
    turns24h: number;
    turns7d: number;
    /** Unix seconds of the last turn. */
    lastUsedAt: number | null;
    models: string[];
    tokens24h: number;
    tokens7d: number;
    /** Estimated tokens of each of the last 7 days, oldest first; the last entry is the 24 hours up to now. */
    dailyTokens: number[];
    /** Estimated tokens of each of the last 24 hours, oldest first; the last entry is the hour up to now. */
    hourlyTokens: number[];
    /** The last limit error is newer than the last successful turn. */
    limitReached: boolean;
    /** Unix seconds of the last limit error. */
    limitAt: number | null;
};
export type UsageStats = { clis: CliUsage[] };

/** Estimated tokens of one CLI and model on one day, over every account. */
export type DailyUsage = {
    /** Days since 1970-01-01 in the local time zone. */
    day: number;
    cli: AgentCli;
    /** Model the turns were sent with; null = the CLI's own default. */
    model: string | null;
    turns: number;
    inputTokens: number;
    outputTokens: number;
};

/** Real tokens of Claude Code or Codex on one local day, read from the CLI's session logs. */
export type SessionLogUsage = {
    /** Days since 1970-01-01 in the local time zone. */
    day: number;
    cli: 'claude' | 'codex';
    model: string | null;
    /** Last segment of the folder the CLI ran in. */
    workspace: string | null;
    /** Input tokens that were neither written to nor read from the prompt cache. */
    inputTokens: number;
    cacheWriteTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    /** Model requests counted. */
    requests: number;
};

/** Live system and Codexis IDE CPU and memory readings. */
export type MachineResourcesSnapshot = {
    cpuPercent: number;
    processCpuPercent: number | null;
    totalMemoryBytes: number;
    usedMemoryBytes: number;
    availableMemoryBytes: number;
    processMemoryBytes: number | null;
    cpuCores: number;
    loadAverage1m: number | null;
    /** Processes below the Codexis IDE process (shells, AI CLIs), parents before their children. */
    childProcesses: ChildProcessUsage[];
};

/** One process started by the Codexis IDE, directly or further down. */
export type ChildProcessUsage = {
    pid: number;
    parentPid: number;
    name: string;
    cpuPercent: number;
    memoryBytes: number;
};

export const ideUsage = {
    /** Records a finished chat turn: sizes only, never the text. Resolves to whether the turn ended on a limit error. */
    record: (turn: {
        profile?: number;
        cli: AgentCli;
        promptCharacters: number;
        answerCharacters: number;
        model: string | null;
        error: string | null;
    }) => invoke<boolean>('usage_record', turn),
    stats: () => invoke<UsageStats>('usage_stats'),
    /** Usage of one account of a CLI, active or not. */
    statsProfile: (cli: AgentCli, profile: number) =>
        invoke<CliUsage>('usage_stats_profile', { cli, profile }),
    /** The whole recorded history by local day, CLI and model. */
    history: () =>
        invoke<DailyUsage[]>('usage_history', {
            utcOffsetMinutes: -new Date().getTimezoneOffset(),
        }),
    /** Real tokens of Claude Code and Codex from their session logs (read-only; only new or changed files are read again). */
    sessionLogs: () =>
        invoke<SessionLogUsage[]>('usage_session_logs', {
            utcOffsetMinutes: -new Date().getTimezoneOffset(),
        }),
    machineResources: () =>
        invoke<MachineResourcesSnapshot>('machine_resources_snapshot'),
};
