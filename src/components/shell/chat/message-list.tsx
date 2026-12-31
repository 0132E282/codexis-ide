import { forwardRef } from 'react';
import logo from '@/assets/logo.png';
import { SubagentView } from '@/components/shell/chat/subagent-view';
import { isLimitError } from '@/components/shell/chat/turn';
import type { PermissionRequest, Turn } from '@/components/shell/chat/turn';
import { TurnView } from '@/components/shell/chat/turn-view';
import { t } from '@/lib/i18n';

export const MessageList = forwardRef<
    HTMLDivElement,
    {
        turns: Turn[];
        viewSubagent: string | null;
        onLeaveSubagent: () => void;
        onChoose: (text: string) => void;
        onReply?: (text: string) => void;
        choicesInPopup?: boolean;
        onSwitchAccount: (turn: Turn, account: number) => void;
        onPermission: (
            turn: Turn,
            request: PermissionRequest,
            allow: boolean,
        ) => void;
        projectName: string;
        waiting?: { id: string; prompt: string; locked: boolean }[];
        onRemoveWaiting?: (id: string) => void;
        onRestoreWaiting?: (id: string) => void;
        runningSubagentCount?: number;
    }
>(function MessageList(
    {
        turns,
        viewSubagent,
        onLeaveSubagent,
        onChoose,
        onReply,
        choicesInPopup = false,
        onSwitchAccount,
        onPermission,
        projectName,
        waiting = [],
        onRemoveWaiting,
        onRestoreWaiting,
        runningSubagentCount = 0,
    },
    bottom,
) {
    return (
        <div
            data-chat-scroll
            className="min-h-0 flex-initial overflow-x-hidden overflow-y-auto overscroll-contain p-4"
        >
            <div className="mx-auto w-full max-w-3xl min-w-0 space-y-6">
                {turns.length === 0 && (
                    <div className="flex flex-col items-center gap-3 pt-[20vh] text-center">
                        <img src={logo} alt="" className="size-12" />
                        <p className="text-sm text-muted-foreground">
                            {t('message_list.send_amessage_to')}
                        </p>
                    </div>
                )}
                {viewSubagent !== null ? (
                    <SubagentView
                        id={viewSubagent}
                        turns={turns}
                        onBack={onLeaveSubagent}
                    />
                ) : (
                    <>
                        {turns.map((turn, index) => (
                            <div key={turn.id}>
                                <TurnView
                                    key={turn.id}
                                    turn={turn}
                                    interactive={
                                        index === turns.length - 1 &&
                                        !turn.running &&
                                        (waiting.length === 0 ||
                                            isLimitError(turn.error ?? ''))
                                    }
                                    pendingPrompts={
                                        index === turns.length - 1
                                            ? waiting
                                            : undefined
                                    }
                                    onRemoveWaiting={onRemoveWaiting}
                                    onRestoreWaiting={onRestoreWaiting}
                                    followUp={
                                        turns[index + 1]?.prompt ??
                                        (index === turns.length - 1
                                            ? (waiting[0]?.prompt ?? null)
                                            : null)
                                    }
                                    onChoose={onChoose}
                                    onReply={onReply}
                                    choicesInPopup={choicesInPopup}
                                    onSwitchAccount={onSwitchAccount}
                                    onPermission={onPermission}
                                    projectName={projectName}
                                    waitingSubagentCount={
                                        index === turns.length - 1
                                            ? runningSubagentCount
                                            : 0
                                    }
                                />
                            </div>
                        ))}
                    </>
                )}
                <div ref={bottom} />
            </div>
        </div>
    );
});
