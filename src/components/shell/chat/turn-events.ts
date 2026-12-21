import type { AgentCli, Step } from '@/lib/ide';
import type { Turn } from '@/components/shell/chat/turn';

export type ToolCallEvent = {
    id: string;
    name: string;
    description: string;
    input: string;
    before?: string;
    after?: string;
    parent?: string;
};

export type ToolResultEvent = {
    id: string;
    output: string;
    error: boolean;
    images?: string[];
    parent?: string;
};

export type SubtextEvent = { parent: string; text: string };

export type SubagentEvent = { id: string; label: string };

export type ContextUsage = {
    used: number;
    window: number | null;
    percent: number | null;
    input: number;
    cacheRead: number;
    cacheCreation: number;
    output: number;
    model: string;
};

export function parsePayload<Payload>(payload: string): Payload | null {
    try {
        return JSON.parse(payload) as Payload;
    } catch {
        return null;
    }
}

export function mergeWaiting(
    waiting: { prompt: string; cli: AgentCli }[],
): { prompt: string; cli: AgentCli } | null {
    if (waiting.length === 0) {
        return null;
    }

    return {
        prompt: waiting.map((item) => item.prompt).join('\n\n'),
        cli: waiting[waiting.length - 1].cli,
    };
}

export function withSpeaker(turn: Turn, cli: AgentCli): Turn {
    return {
        ...turn,
        steps: [...(turn.steps ?? []), { kind: 'speaker', cli }],
    };
}

export function withText(turn: Turn, payload: string): Turn {
    return {
        ...turn,
        answer: turn.answer ? `${turn.answer}\n\n${payload}` : payload,
        steps: [...(turn.steps ?? []), { kind: 'text', text: payload }],
    };
}

export function withDelta(turn: Turn, payload: string): Turn {
    const steps = [...(turn.steps ?? [])];
    const last = steps[steps.length - 1];

    if (last?.kind === 'text') {
        steps[steps.length - 1] = {
            kind: 'text',
            text: last.text + payload,
            streaming: true,
        };
    } else {
        steps.push({ kind: 'text', text: payload, streaming: true });
    }

    return {
        ...turn,
        answer: turn.answer + payload,
        steps,
    };
}

export function withToolCall(turn: Turn, call: ToolCallEvent): Turn {
    const step: Step = {
        kind: 'tool',
        id: call.id,
        name: call.name,
        description: call.description,
        input: call.input,
        change:
            call.before !== undefined && call.after !== undefined
                ? { before: call.before, after: call.after }
                : undefined,
        output: null,
        status: 'running',
    };
    // * The CLI can send the same call again.
    const list =
        call.parent === undefined ? turn.steps : turn.sub?.[call.parent];

    if (list?.some((item) => item.kind === 'tool' && item.id === call.id)) {
        return turn;
    }

    return call.parent === undefined
        ? {
              ...turn,
              answer: turn.answer ? `${turn.answer}\n\n` : '',
              steps: [...(turn.steps ?? []), step],
          }
        : {
              ...turn,
              sub: {
                  ...turn.sub,
                  [call.parent]: [...(turn.sub?.[call.parent] ?? []), step],
              },
          };
}

export function withToolResult(turn: Turn, result: ToolResultEvent): Turn {
    const finish = (list: Step[] | undefined): Step[] | undefined =>
        list?.map((step) =>
            step.kind === 'tool' && step.id === result.id
                ? {
                      ...step,
                      output: result.output,
                      images: result.images,
                      status: result.error
                          ? ('error' as const)
                          : ('ok' as const),
                  }
                : step,
        );

    return result.parent === undefined
        ? { ...turn, steps: finish(turn.steps) }
        : {
              ...turn,
              sub: {
                  ...turn.sub,
                  [result.parent]: finish(turn.sub?.[result.parent]) ?? [],
              },
          };
}

export function withSubtext(turn: Turn, spoken: SubtextEvent): Turn {
    return {
        ...turn,
        sub: {
            ...turn.sub,
            [spoken.parent]: [
                ...(turn.sub?.[spoken.parent] ?? []),
                { kind: 'text', text: spoken.text },
            ],
        },
    };
}
