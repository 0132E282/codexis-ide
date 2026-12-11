export function createRequestFinisher({
    assistantMessages,
    getActiveRequestId,
    setActiveRequestId,
    updateControls,
}) {
    function finishRequest(requestId) {
        if (getActiveRequestId() === requestId) {
            assistantMessages.delete(requestId);
            setActiveRequestId('');
            updateControls();
        }
    }

    return finishRequest;
}
