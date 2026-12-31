export function isImeEvent(event: {
    nativeEvent: { isComposing: boolean };
    keyCode: number;
}): boolean {
    return event.nativeEvent.isComposing || event.keyCode === 229;
}
