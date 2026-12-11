import { errorText } from '@/lib/ide';

import { ideAuth, type AuthStatus, type LimitUsage } from '@/lib/ide-auth';

import { ideProfiles, type Profile } from '@/lib/ide-profiles';

import { ideUsage, type CliUsage } from '@/lib/ide-usage';

import { useCallback, useEffect, useRef, useState } from 'react';

import { POLL_MILLISECONDS, hasUsage } from './account-usage';
import { type ManageAccountsPage } from './manage-accounts-page';

export function useManageAccounts({
    cli,
    onChanged,
}: Parameters<typeof ManageAccountsPage>[0]) {
    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [statuses, setStatuses] = useState<Record<number, AuthStatus>>({});
    const [usages, setUsages] = useState<Record<number, CliUsage>>({});
    const [limits, setLimits] = useState<Record<number, LimitUsage[] | null>>(
        {},
    );
    const requested = useRef(new Set<number>());
    const [detailId, setDetailId] = useState<number | null>(null);
    const [addOpen, setAddOpen] = useState(false);
    const [code, setCode] = useState<string | null>(null);
    const [codeLogin, setCodeLogin] = useState<{
        id: number;
        url: string;
    } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            ideProfiles
                .list()
                .then(async (all) => {
                    const mine = all.filter((profile) => profile.cli === cli);
                    const read = await Promise.all(
                        mine.map((profile) =>
                            ideAuth.statusProfile(cli, profile.id),
                        ),
                    );
                    const used = !hasUsage(cli)
                        ? []
                        : await Promise.all(
                              mine.map((profile) =>
                                  ideUsage.statsProfile(cli, profile.id),
                              ),
                          );

                    setProfiles(mine);
                    setUsages(
                        Object.fromEntries(
                            used.map((usage, index) => [mine[index].id, usage]),
                        ),
                    );
                    setStatuses(
                        Object.fromEntries(
                            mine.map((profile, index) => [
                                profile.id,
                                read[index],
                            ]),
                        ),
                    );
                })
                .catch((caught) => setError(errorText(caught))),
        [cli],
    );

    useEffect(() => {
        void load();

        let reading = false;
        const timer = window.setInterval(() => {
            if (reading) {
                return;
            }

            reading = true;
            void load().finally(() => {
                reading = false;
            });
        }, POLL_MILLISECONDS);

        return () => window.clearInterval(timer);
    }, [load]);

    const signedIn = profiles
        .filter((profile) => statuses[profile.id]?.loggedIn)
        .map((profile) => profile.id)
        .join(',');

    useEffect(() => {
        if (cli !== 'claude') {
            return;
        }

        for (const id of signedIn.split(',').filter(Boolean).map(Number)) {
            if (requested.current.has(id)) {
                continue;
            }

            requested.current.add(id);
            ideAuth
                .claudeUsage(id)
                .then((read) => setLimits((all) => ({ ...all, [id]: read })))
                .catch(() => setLimits((all) => ({ ...all, [id]: null })));
        }
    }, [cli, signedIn]);

    const detail = detailId === null ? undefined : statuses[detailId];

    const rename = (profile: Profile, name: string) => {
        const next = name.trim();

        if (next !== '' && next !== profile.name) {
            run(ideProfiles.rename(cli, profile.id, next));
        }
    };

    const run = (action: Promise<unknown>) => {
        setBusy(true);
        setError(null);
        action
            .then(() => load())
            .then(onChanged)
            .catch((caught) => setError(errorText(caught)))
            .finally(() => setBusy(false));
    };

    const login = (id: number) =>
        ideAuth.login(cli, id).then((shown) => {
            if (cli === 'antigravity' && shown !== null) {
                setCodeLogin({ id, url: shown });
            } else {
                setCode(shown);
            }
        });

    const submitCode = (code: string) =>
        ideAuth.submitCode(cli, codeLogin?.id, code).then(() => {
            setCodeLogin(null);

            return load().then(onChanged);
        });

    const cancelCode = () => {
        void ideAuth.cancelLogin(cli, codeLogin?.id).catch(() => undefined);
        setCodeLogin(null);
    };

    const add = () =>
        run(
            ideProfiles
                .add(cli, `Tài khoản ${profiles.length + 1}`)
                .then(async (all) => {
                    const created = all
                        .filter((profile) => profile.cli === cli)
                        .at(-1);

                    setAddOpen(false);

                    if (created !== undefined) {
                        await login(created.id);
                    }
                }),
        );
    return {
        profiles,
        statuses,
        usages,
        limits,
        detailId,
        setDetailId,
        addOpen,
        setAddOpen,
        code,
        codeLogin,
        busy,
        error,
        detail,
        rename,
        run,
        login,
        submitCode,
        cancelCode,
        add,
    };
}
