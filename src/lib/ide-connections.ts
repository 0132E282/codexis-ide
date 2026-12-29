import { invoke } from '@/lib/invoke';

export type ConnectionAuth =
    'browser' | 'token' | 'tokenOptional' | 'browserOrToken' | 'ownClient';
export type ConnectionTarget = 'claude' | 'codex' | 'ollama';
export type ConnectionService = {
    id: string;
    name: string;
    auth: ConnectionAuth;
    targets: ConnectionTarget[];
    products: string[];
};
export type McpConnection = {
    id: number;
    service: string;
    label: string;
    account: string;
    products: string[];
    targets: ConnectionTarget[];
    hasSecret: boolean;
    needsSignIn: boolean;
    signedIn: ConnectionTarget[];
};
export type ConnectionOverview = {
    services: ConnectionService[];
    connections: McpConnection[];
    callbackPort: number;
};
export type NewConnection = {
    service: string;
    label: string;
    account: string;
    clientId: string;
    secret: string;
    products: string[];
    targets: ConnectionTarget[];
};
export type DuplicateConnection = {
    label: string;
    reason: 'secret' | 'account' | 'label';
};

export const ideConnections = {
    list: () => invoke<ConnectionOverview>('mcp_connections_list'),
    add: (connection: NewConnection, allowDuplicate: boolean) =>
        invoke<{
            duplicates: DuplicateConnection[];
            overview: ConnectionOverview;
        }>('mcp_connection_add', { connection, allowDuplicate }),
    setTargets: (id: number, targets: ConnectionTarget[]) =>
        invoke<ConnectionOverview>('mcp_connection_set_targets', {
            id,
            targets,
        }),
    signIn: (id: number, target: ConnectionTarget) =>
        invoke<ConnectionOverview>('mcp_connection_sign_in', { id, target }),
    cancelSignIn: () => invoke<void>('mcp_connection_cancel_sign_in'),
    remove: (id: number) =>
        invoke<{ signOutFailed: boolean; overview: ConnectionOverview }>(
            'mcp_connection_remove',
            { id },
        ),
};
