import { Cable } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { t } from '@/lib/i18n';
import { errorText } from '@/lib/ide';
import {
    ideConnections,
    type ConnectionOverview,
    type DuplicateConnection,
    type NewConnection,
} from '@/lib/ide-connections';
import { IconSelect } from '../settings-layout';
import { CheckList, TARGET_NAMES } from './target-picker';

const DEFAULT_GOOGLE_PRODUCTS = ['gmail', 'drive', 'calendar'];

const emptyConnection = (service: string): NewConnection => ({
    service,
    label: '',
    account: '',
    clientId: '',
    secret: '',
    products: service === 'google' ? DEFAULT_GOOGLE_PRODUCTS : [],
    targets: [],
});

function Entry({
    id,
    label,
    value,
    type = 'text',
    onChange,
}: {
    id: string;
    label: string;
    value: string;
    type?: 'text' | 'password';
    onChange: (value: string) => void;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                type={type}
                autoComplete="off"
                spellCheck={false}
                value={value}
                onChange={(event) => onChange(event.target.value)}
            />
        </div>
    );
}

export function AddConnectionForm({
    overview,
    onChanged,
}: {
    overview: ConnectionOverview;
    onChanged: (overview: ConnectionOverview) => void;
}) {
    const [draft, setDraft] = useState(() =>
        emptyConnection(overview.services[0]?.id ?? ''),
    );
    const [duplicates, setDuplicates] = useState<DuplicateConnection[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const service = overview.services.find(
        (entry) => entry.id === draft.service,
    );

    if (service === undefined) {
        return null;
    }

    const change = (changes: Partial<NewConnection>) => {
        setDraft({ ...draft, ...changes });
        setDuplicates([]);
    };

    const ownClient = service.auth === 'ownClient';
    const complete =
        draft.label.trim() !== '' &&
        (!['token', 'ownClient'].includes(service.auth) ||
            draft.secret.trim() !== '') &&
        (!ownClient || draft.clientId.trim() !== '') &&
        (service.products.length === 0 || draft.products.length > 0);

    const add = (allowDuplicate: boolean) => {
        setBusy(true);
        setError(null);
        ideConnections
            .add(draft, allowDuplicate)
            .then((added) => {
                setDuplicates(added.duplicates);

                if (added.duplicates.length === 0) {
                    setDraft(emptyConnection(draft.service));
                    onChanged(added.overview);
                }
            })
            .catch((caught) => setError(errorText(caught)))
            .finally(() => setBusy(false));
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();

        if (complete && !busy) {
            add(false);
        }
    };

    return (
        <form
            onSubmit={submit}
            className="flex flex-col gap-3 px-4 py-4 sm:px-5"
        >
            <p className="text-sm font-semibold">{t('connections.add')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                    <Label htmlFor="connection-service">
                        {t('connections.service')}
                    </Label>
                    <IconSelect
                        id="connection-service"
                        icon={Cable}
                        value={draft.service}
                        onChange={(value) => {
                            setDraft(emptyConnection(value));
                            setDuplicates([]);
                        }}
                    >
                        {overview.services.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                                {entry.name}
                            </option>
                        ))}
                    </IconSelect>
                </div>
                <Entry
                    id="connection-label"
                    label={t('connections.label')}
                    value={draft.label}
                    onChange={(label) => change({ label })}
                />
                <Entry
                    id="connection-account"
                    label={t('connections.account')}
                    value={draft.account}
                    onChange={(account) => change({ account })}
                />
                {ownClient && (
                    <Entry
                        id="connection-client-id"
                        label={t('connections.client_id')}
                        value={draft.clientId}
                        onChange={(clientId) => change({ clientId })}
                    />
                )}
                {service.auth !== 'browser' && (
                    <Entry
                        id="connection-secret"
                        type="password"
                        label={t(
                            ownClient
                                ? 'connections.client_secret'
                                : service.auth === 'token'
                                  ? 'connections.token'
                                  : 'connections.token_optional',
                        )}
                        value={draft.secret}
                        onChange={(secret) => change({ secret })}
                    />
                )}
            </div>
            {ownClient && (
                <p className="break-words text-xs text-muted-foreground">
                    {t(`connections.${service.id}_setup`, {
                        url: `http://localhost:${overview.callbackPort}/callback`,
                    })}
                </p>
            )}
            {service.products.length > 0 && (
                <CheckList
                    idPrefix="connection-product"
                    legend={t('connections.products')}
                    options={service.products}
                    selected={draft.products}
                    name={(product) => t(`connections.product_${product}`)}
                    onChange={(products) => change({ products })}
                />
            )}
            <CheckList
                idPrefix="connection-new-target"
                legend={t('connections.load_in')}
                options={service.targets}
                selected={draft.targets}
                name={(target) => TARGET_NAMES[target]}
                onChange={(targets) => change({ targets })}
            />
            {duplicates.length > 0 && (
                <div role="alert" className="flex flex-col gap-2 text-sm">
                    {duplicates.map((duplicate) => (
                        <p
                            key={`${duplicate.label}-${duplicate.reason}`}
                            className="text-destructive"
                        >
                            {t(`connections.duplicate_${duplicate.reason}`, {
                                label: duplicate.label,
                            })}
                        </p>
                    ))}
                    <Button
                        type="button"
                        variant="outline"
                        className="self-start"
                        disabled={busy}
                        onClick={() => add(true)}
                    >
                        {t('connections.add_anyway')}
                    </Button>
                </div>
            )}
            {error !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}
            <Button
                type="submit"
                className="self-start"
                disabled={busy || !complete || duplicates.length > 0}
            >
                {t('common.connect')}
            </Button>
        </form>
    );
}
