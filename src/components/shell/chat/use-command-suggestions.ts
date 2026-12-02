import { useEffect, useMemo, useState } from 'react';
import { ideTools } from '@/lib/ide-tools';
import type { ToolEntry } from '@/lib/ide-tools';
import { builtinEntries } from '@/components/shell/chat/builtin-commands';

const MAX_SUGGESTIONS = 8;

function firstOfEachName(entries: ToolEntry[]): ToolEntry[] {
    const seen = new Set<string>();

    return entries.filter((entry) => {
        const key = entry.name.toLowerCase();

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    });
}

export function useCommandSuggestions(value: string) {
    const [skills, setSkills] = useState<ToolEntry[]>([]);
    const [agents, setAgents] = useState<ToolEntry[]>([]);
    const [activeSuggestion, setActiveSuggestion] = useState(0);
    const [dismissed, setDismissed] = useState(false);

    useEffect(() => {
        ideTools
            .skills()
            .then((listing) => setSkills(firstOfEachName(listing.items)))
            .catch(() => undefined);
        ideTools
            .agents()
            .then((listing) => setAgents(firstOfEachName(listing.items)))
            .catch(() => undefined);
    }, []);

    const query = /^\/(\S*)$/.exec(value)?.[1].toLowerCase() ?? null;
    const mention = /(?:^|\s)@([\w-]*)$/.exec(value)?.[1].toLowerCase() ?? null;
    const prefix = query !== null ? '/' : '@';
    const suggestions = useMemo(() => {
        const builtins = builtinEntries();
        const source =
            query !== null
                ? [
                      ...builtins,
                      ...skills.filter(
                          (skill) =>
                              !builtins.some(
                                  (builtin) =>
                                      builtin.name === skill.name.toLowerCase(),
                              ),
                      ),
                  ]
                : mention !== null
                  ? agents
                  : [];
        const needle = query ?? mention;

        return needle === null
            ? []
            : source
                  .filter((entry) => entry.name.toLowerCase().includes(needle))
                  .slice(0, MAX_SUGGESTIONS);
    }, [skills, agents, query, mention]);

    return {
        prefix,
        suggestions,
        activeSuggestion,
        setActiveSuggestion,
        setDismissed,
        menuOpen: suggestions.length > 0 && !dismissed,
        completed: (entry: ToolEntry) =>
            query !== null
                ? `/${entry.name} `
                : value.replace(/@([\w-]*)$/, `@agent-${entry.name} `),
    };
}
