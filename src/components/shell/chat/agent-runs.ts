import { errorText, onAgentEvent } from '@/lib/ide';
import type { AgentEvent } from '@/lib/ide';

type AgentRun = {
    conversation: { current: number | null };
    handle: (event: AgentEvent) => void;
    stop: () => void;
};

// A run can outlive its pane. Keep routing events to its original session until it finishes.
const runs = new Map<string, AgentRun>();
let listener: ReturnType<typeof onAgentEvent> | undefined;
let nextRun = 0;

export function createRunId() {
    return `run-${Date.now().toString(36)}-${nextRun++}`;
}

export async function registerRun(id: string, run: AgentRun) {
    runs.set(id, run);
    if (!listener) {
        const subscription = onAgentEvent((event) => {
            if (listener === subscription) runs.get(event.runId)?.handle(event);
        });
        listener = subscription;
    }
    await listener;
}

export function releaseRun(id: string) {
    if (!runs.delete(id) || runs.size > 0) return;

    void listener
        ?.then((unlisten) => unlisten())
        .catch((caught) => console.error(errorText(caught)));
    listener = undefined;
}

export function stopConversationRuns(conversation: AgentRun['conversation']) {
    for (const run of runs.values()) {
        if (run.conversation === conversation) run.stop();
    }
}
