import { Children, isValidElement, memo, useMemo } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import ReactMarkdown, {
    defaultUrlTransform,
    type Options,
} from 'react-markdown';
import type { Components, ExtraProps } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { toast } from 'sonner';
import { LocalImage, isLocalImagePath } from '@/components/ai-chat/chat-image';
import { ChoiceCard } from '@/components/ai-chat/choice-card';
import type { ChoiceHandlers } from '@/components/ai-chat/choice-card';
import { CodeBlock } from '@/components/ai-chat/code-block';
import { MermaidBlock } from '@/components/ai-chat/mermaid-block';
import { FileBlock } from '@/components/ai-chat/file-card';
import { parseChoices } from '@/lib/choices-parser';
import { parseDiff } from '@/lib/diff-parser';
import type { DiffRow } from '@/lib/diff-parser';
import { errorText, ide } from '@/lib/ide';
import { cn } from '@/lib/utils';

const ALLOWED_URL = /^(https?:|mailto:|file:)/i;

function openExternalLink(event: MouseEvent<HTMLAnchorElement>) {
    const url = event.currentTarget.getAttribute('href');
    if (!url || !('__TAURI_INTERNALS__' in window)) {
        return;
    }

    if (/^file:\/\//i.test(url)) {
        event.preventDefault();
        try {
            const parsed = new URL(url);
            const path = decodeURIComponent(parsed.pathname);
            const lineMatch = /^#L(\d+)/i.exec(parsed.hash);
            const line = lineMatch ? Number(lineMatch[1]) : undefined;
            window.dispatchEvent(
                new CustomEvent('codexis:open-file', {
                    detail: { path, line },
                }),
            );
        } catch (error) {
            toast.error(errorText(error));
        }
        return;
    }

    if (!/^https?:\/\//i.test(url)) {
        return;
    }

    event.preventDefault();
    void ide
        .browserOpenExternal(url)
        .catch((error) => toast.error(errorText(error)));
}

/** * Only http/https/mailto links survive; anything else (relative, javascript:, data:, irc:...) is dropped. */
function transformUrl(url: string, key: string): string {
    // * A picture path on this machine is shown through the backend (`LocalImage`), which only reads the project and temp folders.
    if (key === 'src' && isLocalImagePath(url)) {
        return url;
    }

    const safe = defaultUrlTransform(url);

    return ALLOWED_URL.test(safe) ? safe : '';
}

const LANGUAGE_CLASS = /(?:^|\s)language-([^\s]+)/;
const META_TITLE = /(?:title|file|path)=(?:"([^"]*)"|'([^']*)'|(\S+))/;
const DIFF_LANGUAGES = new Set(['diff', 'patch']);

type CodeInfo = {
    title: string;
    /** Name from the block's `title="..."` meta only (never the language fallback). */
    name: string | null;
    code: string;
    language: string | undefined;
    diffRows: DiffRow[] | null;
};

/** First +++ b/path (or --- a/path) of a diff, ignoring /dev/null. */
function diffFileName(rows: DiffRow[]): string | null {
    for (const prefix of ['+++ ', '--- ']) {
        const row = rows.find(
            (candidate) =>
                candidate.kind === 'file' && candidate.text.startsWith(prefix),
        );
        const path = row?.text
            .slice(prefix.length)
            .split('\t')[0]
            .trim()
            .replace(/^[ab]\//, '');

        if (path && path !== '/dev/null') {
            return path;
        }
    }

    return null;
}

/** Title (file name > language > "code"), raw source and parsed diff rows for a fenced block; null if <pre> has no plain-text code child. */
function readCodeBlock(
    children: ReactNode,
    node: ExtraProps['node'],
): CodeInfo | null {
    const child = Children.toArray(children)[0];

    if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) {
        return null;
    }

    const { className, children: code } = child.props;

    if (typeof code !== 'string') {
        return null;
    }

    const language = LANGUAGE_CLASS.exec(className ?? '')?.[1]?.toLowerCase();
    const codeNode = node?.children[0];
    const meta =
        codeNode?.type === 'element' && typeof codeNode.data?.meta === 'string'
            ? codeNode.data.meta
            : '';
    const titleMatch = META_TITLE.exec(meta);
    const metaTitle = titleMatch?.[1] ?? titleMatch?.[2] ?? titleMatch?.[3];
    const diffRows =
        language && DIFF_LANGUAGES.has(language) ? parseDiff(code) : null;
    const title =
        metaTitle || (diffRows && diffFileName(diffRows)) || language || 'code';

    return { title, name: metaTitle ?? null, code, language, diffRows };
}

const baseComponents: Components = {
    h1: ({ node: _node, className, ...props }) => (
        <h1
            className={cn('mt-4 mb-2 text-lg font-semibold', className)}
            {...props}
        />
    ),
    h2: ({ node: _node, className, ...props }) => (
        <h2
            className={cn('mt-4 mb-2 text-base font-semibold', className)}
            {...props}
        />
    ),
    h3: ({ node: _node, className, ...props }) => (
        <h3
            className={cn('mt-4 mb-2 text-sm font-semibold', className)}
            {...props}
        />
    ),
    h4: ({ node: _node, className, ...props }) => (
        <h4
            className={cn('mt-3 mb-1.5 text-sm font-semibold', className)}
            {...props}
        />
    ),
    h5: ({ node: _node, className, ...props }) => (
        <h5
            className={cn('mt-3 mb-1.5 text-sm font-medium', className)}
            {...props}
        />
    ),
    h6: ({ node: _node, className, ...props }) => (
        <h6
            className={cn(
                'mt-3 mb-1.5 text-sm font-medium text-muted-foreground',
                className,
            )}
            {...props}
        />
    ),
    p: ({ node: _node, className, ...props }) => (
        <p className={cn('my-3', className)} {...props} />
    ),
    ul: ({ node: _node, className, ...props }) => (
        <ul className={cn('my-3 list-disc pl-5', className)} {...props} />
    ),
    ol: ({ node: _node, className, ...props }) => (
        <ol className={cn('my-3 list-decimal pl-5', className)} {...props} />
    ),
    li: ({ node: _node, className, ...props }) => (
        <li className={cn('my-1', className)} {...props} />
    ),
    blockquote: ({ node: _node, className, ...props }) => (
        <blockquote
            className={cn(
                'my-3 border-l-2 border-border pl-3 text-muted-foreground',
                className,
            )}
            {...props}
        />
    ),
    hr: ({ node: _node, className, ...props }) => (
        <hr className={cn('my-4 border-border', className)} {...props} />
    ),
    a: ({ node: _node, className, ...props }) => (
        <a
            className={cn(
                'font-medium break-all text-primary underline underline-offset-2 hover:opacity-80',
                className,
            )}
            target="_blank"
            rel="noreferrer noopener"
            {...props}
            onClick={openExternalLink}
        />
    ),
    // * Remote images would auto-load (tracking/leaks): show the alt text as a plain link instead.
    img: ({ node: _node, src, alt }) =>
        typeof src === 'string' && isLocalImagePath(src) ? (
            <LocalImage path={src} alt={alt ?? ''} />
        ) : typeof src === 'string' && src !== '' ? (
            <a
                href={src}
                onClick={openExternalLink}
                target="_blank"
                rel="noreferrer noopener"
                className="font-medium break-all text-primary underline underline-offset-2 hover:opacity-80"
            >
                {alt || src}
            </a>
        ) : (
            <span>{alt}</span>
        ),
    code: ({ node: _node, className, ...props }) => (
        // * Fenced blocks carry a `language-*` class (or sit inside <pre>); inline code gets the pill style.
        <code
            className={cn(
                !className &&
                    'rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] [pre_&]:bg-transparent [pre_&]:p-0 [pre_&]:text-xs',
                className,
            )}
            {...props}
        />
    ),
    table: ({ node: _node, className, ...props }) => (
        <div className="my-3 overflow-x-auto rounded-[0.75rem] border border-border">
            <table
                // * Wider than the panel, the table scrolls sideways (its box has overflow-x-auto) instead of squeezing the columns into one word per line.
                className={cn(
                    'w-full min-w-[40rem] border-collapse text-left',
                    className,
                )}
                {...props}
            />
        </div>
    ),
    thead: ({ node: _node, className, ...props }) => (
        <thead className={cn('bg-muted', className)} {...props} />
    ),
    tr: ({ node: _node, className, ...props }) => (
        <tr
            className={cn('border-b border-border last:border-b-0', className)}
            {...props}
        />
    ),
    th: ({ node: _node, className, ...props }) => (
        <th
            className={cn(
                'px-3 py-2 font-semibold whitespace-nowrap',
                className,
            )}
            {...props}
        />
    ),
    td: ({ node: _node, className, ...props }) => (
        <td className={cn('px-3 py-2 align-top', className)} {...props} />
    ),
};

function buildComponents(choiceHandlers?: ChoiceHandlers): Components {
    return {
        ...baseComponents,
        pre: ({ node, className, children, ...props }) => {
            // * Fenced blocks get a title bar + copy button; ```diff / ```patch render as a GitHub-style diff when they parse.
            const info = readCodeBlock(children, node);

            if (info?.language === 'choices' && choiceHandlers) {
                const parsed = parseChoices(info.code);

                // * Anything that is not a strict, valid choices block stays a plain code block.
                if (parsed) {
                    return <ChoiceCard choices={parsed} {...choiceHandlers} />;
                }
            }

            if (info?.language === 'mermaid') {
                return <MermaidBlock code={info.code} />;
            }

            if (!info) {
                return (
                    <pre
                        className={cn(
                            'my-3 overflow-x-auto rounded-[0.75rem] border border-border bg-muted p-3 font-mono text-xs leading-relaxed',
                            className,
                        )}
                        {...props}
                    >
                        {children}
                    </pre>
                );
            }

            const block = (
                <CodeBlock
                    title={info.title}
                    code={info.code}
                    diffRows={info.diffRows}
                >
                    {children}
                </CodeBlock>
            );

            // * A block that is a file (named, or a complete svg/html document, or a long block of a known type) becomes a file card; otherwise it stays the plain code block.
            if (!info.diffRows && info.language !== 'diff') {
                return (
                    <FileBlock
                        code={info.code}
                        language={info.language}
                        name={info.name}
                        fallback={block}
                    />
                );
            }

            return block;
        },
    };
}

// * HTML of a README (centred headings, badges): the default allow list plus `align` and the sizes of an image; scripts, handlers and styles stay out.
const HTML_SCHEMA = {
    ...defaultSchema,
    attributes: {
        ...defaultSchema.attributes,
        '*': [...(defaultSchema.attributes?.['*'] ?? []), 'align'],
        img: [
            ...(defaultSchema.attributes?.img ?? []),
            'width',
            'height',
            'align',
        ],
    },
};

type MarkdownContentProps = {
    content: string;
    /** Renders the HTML inside the markdown (sanitized); for opened files, never for chat text. */
    html?: boolean;
    /** Enables ```choices cards; without it such a block is a normal code block. */
    choices?: ChoiceHandlers;
};

function areMarkdownPropsEqual(
    previous: MarkdownContentProps,
    next: MarkdownContentProps,
): boolean {
    return (
        previous.content === next.content &&
        previous.html === next.html &&
        previous.choices?.interactive === next.choices?.interactive &&
        previous.choices?.answer === next.choices?.answer &&
        previous.choices?.onChoose === next.choices?.onChoose &&
        previous.choices?.inPopup === next.choices?.inPopup
    );
}

// * One shared empty list: a new `[]` on every render would hand the markdown pipeline different plugins each time.
const NO_PLUGINS: NonNullable<Options['rehypePlugins']> = [];

const HTML_PLUGINS: NonNullable<Options['rehypePlugins']> = [
    rehypeRaw,
    [rehypeSanitize, HTML_SCHEMA],
];

/** * Renders assistant text as GFM markdown. Raw HTML stays inert text unless `html` is set (a file preview): then it is parsed and sanitized. */
// * Memoised: while an answer streams, every earlier text step of the turn keeps the same text and must not be parsed again for each new piece.
export const MarkdownContent = memo(function MarkdownContent({
    content,
    choices,
    html = false,
}: MarkdownContentProps) {
    const components = useMemo(
        () => buildComponents(choices),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [choices?.interactive, choices?.answer, choices?.onChoose],
    );

    return (
        <div className="pm-markdown text-[15px] leading-[1.65] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
            <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={html ? HTML_PLUGINS : NO_PLUGINS}
                urlTransform={transformUrl}
                components={components}
            >
                {content}
            </ReactMarkdown>
        </div>
    );
}, areMarkdownPropsEqual);
