import { AttachmentView } from '@/components/shell/chat/attachment-view';
import { splitPrompt } from '@/components/shell/chat/turn';
import { cn } from '@/lib/utils';

function HighlightedText({ text }: { text: string }) {
    return text
        .split(/((?:^|(?<=\s))\/[\w:-]+(?=\s|$))/g)
        .map((piece, index) =>
            index % 2 === 1 ? (
                <span key={index} className="font-medium text-primary">
                    {piece}
                </span>
            ) : (
                piece
            ),
        );
}

export function UserMessage({
    prompt,
    queued = false,
}: {
    prompt: string;
    queued?: boolean;
}) {
    const { text, files } = splitPrompt(prompt);

    return (
        <div
            className={cn(
                'flex w-fit max-w-[85%] min-w-0 flex-col items-end gap-2',
                !queued && 'ml-auto',
            )}
        >
            {files.length > 0 && (
                <ul className="flex max-w-full flex-wrap justify-end gap-2">
                    {files.map((file) => (
                        <li key={file.path} className="min-w-0">
                            <AttachmentView path={file.path} name={file.name} />
                        </li>
                    ))}
                </ul>
            )}
            {text !== '' && (
                <div className="flex max-w-full min-w-0 items-start gap-2">
                    <p className="max-h-80 min-w-0 overflow-x-hidden overflow-y-auto rounded-[1.25rem] bg-muted px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                        <HighlightedText text={text} />
                    </p>
                </div>
            )}
        </div>
    );
}
