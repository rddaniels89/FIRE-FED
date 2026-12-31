import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, RefreshCw } from 'lucide-react';
import { fetchOverview } from '../../lib/admin/api';
import {
  ACTION_LABELS,
  SEGMENTS,
  filterUsers,
  formatDate,
  newsletterCsv,
  newsletterRecipients,
  planLabel,
} from '../../lib/admin/view';
import UserPanel from './UserPanel';

const ROWS_PER_PAGE = 50;

function downloadCsv(users) {
  const url = URL.createObjectURL(new Blob([newsletterCsv(users)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `firefed-newsletter-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

const OUTCOME_LABELS = { done: 'Done', failed: 'Failed', started: 'No result recorded' };

function ActionLog({ actions, users }) {
  const emails = useMemo(() => new Map(users.map((u) => [u.id, u.email])), [users]);
  return (
    <section className="card p-5" aria-labelledby="admin-log-heading">
      <h2 id="admin-log-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
        Your recent actions
      </h2>
      {actions.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">None yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">
          {actions.map((entry) => (
            <li key={entry.id} className="py-2 text-sm text-slate-700 dark:text-slate-300">
              <span className="font-medium">{ACTION_LABELS[entry.action] ?? entry.action}</span>
              {' · '}
              <span className="break-all">
                {emails.get(entry.target_user_id) ?? `deleted account ${entry.target_user_id.slice(0, 8)}`}
              </span>
              {' · '}
              {new Date(entry.created_at).toLocaleString()}
              {' · '}
              {OUTCOME_LABELS[entry.outcome] ?? entry.outcome}
              {entry.outcome === 'failed' && entry.detail && `: ${entry.detail}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The owner's page: who is using FireFed, and the actions they can take on an
 * account. The server decides who may see it. Anyone else gets `notFound`.
 */
export default function AdminPage({ notFound }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [segment, setSegment] = useState('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);
  const [limit, setLimit] = useState(ROWS_PER_PAGE);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchOverview();
      setOverview({ ...next, loadedAt: Date.now() });
      setError(null);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const users = useMemo(() => overview?.users ?? [], [overview]);
  const visible = useMemo(() => filterUsers(users, { segment, query }), [users, segment, query]);

  if (error && [401, 403].includes(error.status)) return notFound;

  if (!overview) {
    return (
      <div className="py-16 text-center text-slate-600 dark:text-slate-300">
        {error ? (
          <>
            <p role="alert">The admin page could not load: {error.message}</p>
            <button type="button" className="btn-secondary btn-sm mt-4" onClick={load} disabled={loading}>
              Try again
            </button>
          </>
        ) : (
          <p>Loading…</p>
        )}
      </div>
    );
  }

  const choose = (id) => {
    setSegment(id);
    setLimit(ROWS_PER_PAGE);
    setOpenId(null);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold navy-text">Admin</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Last saved scenario from any user: {formatDate(overview.lastScenarioSavedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => downloadCsv(users)}
            disabled={newsletterRecipients(users).length === 0}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export newsletter list
          </button>
        </div>
      </header>

      {!overview.actionsReady && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
          Actions are off until you run supabase-admin-schema.sql in the Supabase SQL editor.
        </p>
      )}
      {overview.truncated && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
          Only the first {users.length.toLocaleString()} accounts are shown, so these counts are too low.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          Refresh failed, so this may be out of date: {error.message}
        </p>
      )}
      <p role="status" className={notice ? 'rounded-lg bg-green-100 p-3 text-sm text-green-800 dark:bg-green-900/20 dark:text-green-300' : 'sr-only'}>
        {notice}
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="group" aria-label="Filter users">
        {SEGMENTS.map((item) => {
          const active = segment === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => choose(item.id)}
              className={`focus-ring card p-4 text-left hover:border-navy-400 dark:hover:border-navy-400 ${
                active ? 'border-navy-600 ring-1 ring-navy-600 dark:border-navy-300 dark:ring-navy-300' : ''
              }`}
            >
              <span className="block text-sm text-slate-600 dark:text-slate-400">{item.label}</span>
              <span className="stat-figure mt-1 block text-2xl font-semibold text-slate-900 dark:text-white">
                {filterUsers(users, { segment: item.id }).length.toLocaleString()}
              </span>
            </button>
          );
        })}
      </div>

      <section className="card overflow-hidden" aria-labelledby="admin-users-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 id="admin-users-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {SEGMENTS.find((s) => s.id === segment).label}{' '}
            <span className="font-normal text-slate-500 dark:text-slate-400">({visible.length.toLocaleString()})</span>
          </h2>
          <input
            type="search"
            className="input-field w-full py-2 sm:w-72"
            placeholder="Search by email"
            aria-label="Search by email"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(ROWS_PER_PAGE);
            }}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-y border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-5 py-2 font-medium">Email</th>
                <th scope="col" className="px-3 py-2 font-medium">Plan</th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">Joined</th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">Last sign-in</th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">Newsletter</th>
                <th scope="col" className="hidden px-5 py-2 text-right font-medium md:table-cell">Scenarios</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700 dark:divide-slate-700 dark:text-slate-300">
              {visible.slice(0, limit).map((user) => {
                const isOpen = openId === user.id;
                const Chevron = isOpen ? ChevronDown : ChevronRight;
                return (
                  <Fragment key={user.id}>
                    <tr>
                      <td className="px-5 py-2">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => {
                            setOpenId(isOpen ? null : user.id);
                            setNotice(null);
                          }}
                          className="focus-ring flex items-center gap-2 rounded py-1 text-left font-medium text-slate-900 hover:text-navy-700 dark:text-slate-100 dark:hover:text-navy-300"
                        >
                          <Chevron className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="break-all">{user.email || 'No email'}</span>
                        </button>
                        {!user.confirmed && (
                          <span className="ml-6 text-xs text-amber-700 dark:text-amber-300">Email not confirmed</span>
                        )}
                      </td>
                      <td className="px-3 py-2">{planLabel(user)}</td>
                      <td className="hidden whitespace-nowrap px-3 py-2 sm:table-cell">{formatDate(user.createdAt)}</td>
                      <td className="hidden whitespace-nowrap px-3 py-2 md:table-cell">{formatDate(user.lastSignInAt)}</td>
                      <td className="hidden px-3 py-2 md:table-cell">{user.newsletter ? 'Yes' : 'No'}</td>
                      <td className="tabular hidden px-5 py-2 text-right md:table-cell">{user.scenarioCount}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={6} className="p-0">
                          <UserPanel
                            // Remounted after each reload, so payments are read again after a refund.
                            key={overview.loadedAt}
                            user={user}
                            actionsReady={overview.actionsReady}
                            onDone={(message) => {
                              setNotice(message);
                              load();
                            }}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {visible.length === 0 && (
          <p className="p-5 text-sm text-slate-500 dark:text-slate-400">No users match.</p>
        )}
        {visible.length > limit && (
          <div className="p-4 text-center">
            <button type="button" className="btn-secondary btn-sm" onClick={() => setLimit(limit + ROWS_PER_PAGE)}>
              Show more
            </button>
          </div>
        )}
      </section>

      {overview.actionsReady && <ActionLog actions={overview.actions} users={users} />}

      <p className="text-xs text-slate-500 dark:text-slate-400">
        The newsletter export has everyone who opted in and confirmed their email. It does not know who unsubscribed
        later, so remove those people before you send from anywhere else.
      </p>
    </div>
  );
}
