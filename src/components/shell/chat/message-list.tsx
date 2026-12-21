import { forwardRef } from 'react';
import { Reply } from 'lucide-react';
import logo from '@/assets/logo.png';
import { SubagentView } from '@/components/shell/chat/subagent-view';
import { AttachmentView } from '@/components/shell/chat/attachment-view';
import { splitPrompt } from '@/components/shell/chat/turn';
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
        waiting?: string[];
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
                                        !turn.running
                                    }
                                    followUp={turns[index + 1]?.prompt ?? null}
                                    onChoose={onChoose}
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
                                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                                    {onReply && turn.prompt && (
                                        <button
                                            type="button"
                                            aria-label="Trả lời tin nhắn"
                                            title="Trả lời tin nhắn"
                                            className="text-muted-foreground hover:text-foreground"
                                            onClick={() => onReply(turn.prompt)}
                                        >
                                            <Reply
                                                aria-hidden="true"
                                                className="size-4"
                                            />
                                        </button>
                                    )}
                                    {onReply && turn.answer && (
                                        <button
                                            type="button"
                                            className="text-xs text-muted-foreground hover:text-foreground"
                                            onClick={() =>
                                                onReply(
                                                    turn.answer || turn.prompt,
                                                )
                                            }
                                        >
                                            Trả lời
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                        {waiting.map((prompt, index) => {
                            const { text, files } = splitPrompt(prompt);

                            return (
                                <div
                                    key={`${index}-${prompt}`}
                                    className="ml-auto flex w-fit max-w-[85%] min-w-0 flex-col items-end gap-2"
                                >
                                    {files.length > 0 && (
                                        <ul className="flex flex-wrap justify-end gap-2">
                                            {files.map((file) => (
                                                <li key={file.path}>
                                                    <AttachmentView
                                                        path={file.path}
                                                        name={file.name}
                                                    />
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    {text !== '' && (
                                        <p className="max-h-80 max-w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl bg-muted px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                                            {text}
                                        </p>
                                    )}
                                </div>
                            );
                        })}
                    </>
                )}
                <div ref={bottom} />
            </div>
        </div>
    );
});
