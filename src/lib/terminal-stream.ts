type TerminalChunk = { data: string; end?: number };

export function createTerminalStream(
    adopting: boolean,
    write: (text: string) => void,
) {
    let pending: TerminalChunk[] | null = adopting ? [] : null;
    let snapshotEnd = 0;
    let writes = Promise.resolve();

    function receive(chunk: TerminalChunk) {
        if (pending) {
            pending.push(chunk);
        } else if (chunk.end === undefined || chunk.end > snapshotEnd) {
            write(chunk.data);
        }
    }

    return {
        receive,
        restore(snapshot: { data: string; end: number }) {
            // Events covered by the snapshot may also arrive after the IPC response.
            snapshotEnd = snapshot.end;
            write(snapshot.data);
            const buffered = pending;
            pending = null;
            buffered?.forEach(receive);
        },
        discardPending() {
            pending = null;
        },
        enqueue(send: () => Promise<void>) {
            // Keyboard input and dropped paths must reach the PTY in the same order.
            writes = writes.then(send).catch((error) => console.error(error));
        },
    };
}
