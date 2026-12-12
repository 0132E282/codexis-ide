import { defaultUrlTransform } from 'react-markdown';

function hasControlCharacters(text: string): boolean {
    for (const character of text) {
        const code = character.charCodeAt(0);
        if (code < 32 || code === 127) return true;
    }
    return false;
}

export function parseMarkdownLink(url: string) {
    const href = url.trim();
    if (href === '' || hasControlCharacters(href)) return null;
    if (/^(?:https?:|mailto:)/i.test(href)) {
        const safe = defaultUrlTransform(href);
        return safe === '' ? null : { kind: 'external' as const, href: safe };
    }
    if (href.startsWith('#')) return { kind: 'fragment' as const, href };

    try {
        let path: string;
        if (/^file:/i.test(href)) {
            const file = new URL(href);
            if (file.hostname !== '' && file.hostname !== 'localhost')
                return null;
            path = decodeURIComponent(file.pathname).replace(
                /^\/([a-z]:\/)/i,
                '$1',
            );
        } else {
            path = decodeURIComponent(href.split(/[?#]/)[0]);
        }
        const protocolPath = path.trimStart();
        if (
            path === '' ||
            hasControlCharacters(path) ||
            /^(?:\/\/|\\\\)/.test(protocolPath) ||
            (/^[a-z][a-z\d+.-]*:/i.test(protocolPath) &&
                !/^[a-z]:[/\\]/i.test(protocolPath))
        )
            return null;
        return { kind: 'local' as const, path };
    } catch {
        return null;
    }
}

export function transformMarkdownUrl(url: string, key: string): string {
    const link = parseMarkdownLink(url);
    if (link === null) return '';
    if (key === 'href') return url;
    if (link.kind !== 'local') return link.href;
    return /\.(?:png|jpe?g|gif|webp)$/i.test(link.path) ? link.path : '';
}
