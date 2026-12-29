import type { languages } from 'monaco-editor';
import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { INITIAL, type StateStack } from 'shiki/textmate';

const GRAMMARS = {
    javascript: { name: 'jsx', load: () => import('shiki/langs/jsx.mjs') },
    typescript: {
        name: 'typescript',
        load: () => import('shiki/langs/typescript.mjs'),
    },
    typescriptreact: { name: 'tsx', load: () => import('shiki/langs/tsx.mjs') },
    rust: { name: 'rust', load: () => import('shiki/langs/rust.mjs') },
    python: { name: 'python', load: () => import('shiki/langs/python.mjs') },
    go: { name: 'go', load: () => import('shiki/langs/go.mjs') },
};

export type ShikiLanguage = keyof typeof GRAMMARS;

const SCOPE_TOKENS: [string, string][] = [
    ['comment', 'comment'],
    ['punctuation.definition.comment', 'comment'],
    ['punctuation.definition.string', 'string'],
    ['punctuation.definition.template-expression', 'delimiter'],
    ['punctuation.section.embedded', 'delimiter'],
    ['constant.character.escape', 'string'],
    ['string.regexp', 'regexp'],
    ['string', 'string'],
    ['constant.numeric', 'number'],
    ['constant.language', 'keyword'],
    ['keyword.control', 'keyword.flow'],
    ['keyword.operator.new', 'keyword'],
    ['keyword.operator.expression', 'keyword'],
    ['keyword.operator', 'delimiter'],
    ['keyword', 'keyword'],
    ['storage', 'keyword'],
    ['variable.language', 'keyword'],
    ['entity.name.function', 'function'],
    ['support.function', 'function'],
    ['support.class.component', 'type'],
    ['entity.name.tag', 'tag'],
    ['entity.other.attribute-name', 'attribute.name'],
    ['support.type.property-name', 'attribute.name'],
    ['entity.name.type', 'type'],
    ['entity.name.class', 'type'],
    ['entity.other.inherited-class', 'type'],
    ['support.type', 'type'],
    ['support.class', 'type'],
    ['variable', 'variable'],
    ['meta.object-literal.key', 'variable'],
    ['punctuation', 'delimiter'],
    ['meta.brace', 'delimiter'],
];

const PLAIN_BOUNDARIES = [
    'meta.embedded',
    'meta.template.expression',
    'meta.jsx.children',
];

const MAX_LINE_LENGTH = 20_000;
const LINE_TIME_LIMIT_MS = 500;

const isScope = (scope: string, prefix: string) =>
    scope === prefix || scope.startsWith(`${prefix}.`);

function tokenOf(scopes: string[]): string {
    for (let index = scopes.length - 1; index >= 0; index--) {
        const scope = scopes[index];
        const match = SCOPE_TOKENS.find(([prefix]) => isScope(scope, prefix));

        if (match !== undefined) {
            return match[1];
        }

        if (PLAIN_BOUNDARIES.some((prefix) => isScope(scope, prefix))) {
            break;
        }
    }

    return '';
}

class LineState implements languages.IState {
    constructor(readonly stack: StateStack) {}

    clone() {
        return new LineState(this.stack);
    }

    equals(other: languages.IState) {
        return other instanceof LineState && other.stack.equals(this.stack);
    }
}

let highlighter: Promise<HighlighterCore> | null = null;

export async function shikiTokensProvider(
    language: ShikiLanguage,
): Promise<languages.TokensProvider> {
    highlighter ??= createHighlighterCore({
        themes: [],
        langs: [],
        engine: createJavaScriptRegexEngine({ forgiving: true }),
    });

    const core = await highlighter;
    const { name, load } = GRAMMARS[language];

    await core.loadLanguage(load());

    const grammar = core.getLanguage(name);

    return {
        getInitialState: () => new LineState(INITIAL),
        tokenize(line, state) {
            const previous = (state as LineState).stack;

            if (line.length > MAX_LINE_LENGTH) {
                return {
                    endState: state,
                    tokens: [{ startIndex: 0, scopes: '' }],
                };
            }

            const result = grammar.tokenizeLine(
                line,
                previous,
                LINE_TIME_LIMIT_MS,
            );

            return {
                endState: new LineState(result.ruleStack),
                tokens: result.tokens.map((token) => ({
                    startIndex: token.startIndex,
                    scopes: tokenOf(token.scopes),
                })),
            };
        },
    };
}
