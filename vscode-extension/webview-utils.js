export function addWebviewCacheToken(uri, token) {
    return uri.with({
        query: `${uri.query}${uri.query ? '&' : ''}v=${token}`,
    });
}
