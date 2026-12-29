import { useLocalBranches } from '@/components/ai-chat/branch-popover';
import { useLocalChanges } from '@/components/ai-chat/local-changes';

export function useProjectContext(root: string, isLive: boolean) {
    const branches = useLocalBranches(root);
    const changes = useLocalChanges(root, isLive);

    return {
        branch: branches.data?.current ?? null,
        isGit: changes.git,
        files: changes.files,
        error: changes.error,
    };
}

export type ProjectContext = ReturnType<typeof useProjectContext>;
