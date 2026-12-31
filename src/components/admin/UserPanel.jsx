import { useEffect, useId, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { fetchPayments, runAdminAction } from '../../lib/admin/api';
import { formatDate, formatMoney } from '../../lib/admin/view';

/** The confirm step. Actions that cannot be undone also ask for the email address. */
function Confirm({ request, email, busy, error, onCancel, onConfirm }) {
  const [typed, setTyped] = useState('');
  const inputId = useId();
  const matches = !request.typeEmail || typed.trim().toLowerCase() === email.toLowerCase();

  return (
    <form
      className="mt-4 rounded-lg border border-slate-300 bg-white p-4 dark:border-slate-600 dark:bg-slate-800"
      onSubmit={(event) => {
        event.preventDefault();
        if (matches && !busy) onConfirm(typed.trim());
      }}
    >
      <p className="font-medium text-slate-900 dark:text-slate-100">{request.title}</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{request.detail}</p>
      {request.typeEmail && (
        <div className="mt-3">
          <label htmlFor={inputId} className="label">
            Type the account&rsquo;s email address to confirm
          </label>
          <input
            id={inputId}
            className="input-field w-full max-w-sm"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!matches || busy}
          className={
            request.typeEmail
              ? 'focus-ring btn-sm rounded-lg bg-red-700 font-medium text-white hover:bg-red-800 disabled:opacity-50'
              : 'btn-primary btn-sm'
          }
        >
          {busy ? 'Working…' : request.button}
        </button>
        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Payments({ user, disabled, onRefund }) {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    let stale = false;
    fetchPayments(user.id).then(
      (payments) => !stale && setState({ status: 'ready', payments }),
      (error) => !stale && setState({ status: 'error', message: error.message })
    );
    return () => {
      stale = true;
    };
  }, [user.id]);

  if (state.status === 'loading') return <p className="text-sm text-slate-500">Loading payments…</p>;
  if (state.status === 'error') {
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-300">
        Payments could not be loaded: {state.message}
      </p>
    );
  }
  if (!state.payments.length) return <p className="text-sm text-slate-500 dark:text-slate-400">No payments.</p>;

  return (
    <ul className="divide-y divide-slate-200 dark:divide-slate-700">
      {state.payments.map((payment) => {
        const remaining = payment.amount - payment.refunded;
        const money = (amount) => formatMoney(amount, payment.currency);
        return (
          <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <span className="tabular">
              {money(payment.amount)} on {formatDate(payment.createdAt)}
              {payment.refunded > 0 && `, ${money(payment.refunded)} refunded`}
              {payment.disputed && ', disputed'}
            </span>
            {remaining > 0 && !payment.disputed && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={disabled}
                onClick={() =>
                  onRefund({
                    typeEmail: true,
                    title: `Refund ${money(remaining)}?`,
                    detail:
                      'The money goes back to the original payment method and this cannot be undone. It does not cancel the subscription, which will bill again unless you cancel it in Stripe.',
                    button: `Refund ${money(remaining)}`,
                    success: `Refunded ${money(remaining)}.`,
                    payload: { action: 'refund', chargeId: payment.id, amount: remaining },
                  })
                }
              >
                Refund {money(remaining)}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function accountActions(user) {
  const list = [];
  if (user.plan === 'free') {
    list.push({
      title: 'Give this account Pro at no charge?',
      detail: 'It lasts until you remove it. They see it the next time they sign in, or within about an hour.',
      button: 'Give Pro',
      success: 'Pro given.',
      payload: { action: 'grant_pro' },
    });
  }
  if (user.plan === 'complimentary') {
    list.push({
      title: 'Remove complimentary Pro?',
      detail: 'They go back to the free plan within about an hour. Their saved scenarios are kept.',
      button: 'Remove Pro',
      success: 'Pro removed.',
      payload: { action: 'remove_pro' },
    });
  }
  if (!user.confirmed) {
    list.push({
      title: 'Send the confirmation email again?',
      detail: 'They get a new link to confirm their address.',
      button: 'Resend confirmation',
      success: 'Confirmation email sent.',
      payload: { action: 'resend_confirmation' },
    });
  }
  list.push({
    title: 'Send a password reset email?',
    detail: 'They get a link to choose a new password. Their current one keeps working until they do.',
    button: 'Send password reset',
    success: 'Password reset email sent.',
    payload: { action: 'send_password_reset' },
  });
  if (!user.isAdmin) {
    list.push({
      typeEmail: true,
      title: 'Delete this account?',
      detail: `This permanently deletes the account and its ${user.scenarioCount} saved ${
        user.scenarioCount === 1 ? 'scenario' : 'scenarios'
      }, and cancels any Stripe subscription immediately. It does not refund anything or remove them from your newsletter provider. It cannot be undone.`,
      button: 'Delete account',
      success: 'Account deleted.',
      payload: { action: 'delete_user' },
    });
  }
  return list;
}

export default function UserPanel({ user, actionsReady, onDone }) {
  const [request, setRequest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const open = (next) => {
    setError(null);
    setRequest(next);
  };

  const confirm = async (typedEmail) => {
    setBusy(true);
    setError(null);
    try {
      await runAdminAction({
        ...request.payload,
        userId: user.id,
        ...(request.typeEmail ? { confirmEmail: typedEmail } : {}),
      });
    } catch (cause) {
      setError(cause.message);
      setBusy(false);
      return;
    }
    setBusy(false);
    setRequest(null);
    onDone(request.success);
  };

  return (
    <div className="space-y-5 bg-slate-50 p-4 sm:p-5 dark:bg-slate-900">
      {user.subscriptionStatus && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Subscription record: {user.subscriptionStatus.replaceAll('_', ' ')}
          {user.currentPeriodEnd &&
            `, ${user.cancelAtPeriodEnd ? 'ends' : 'current period ends'} ${formatDate(user.currentPeriodEnd)}`}
        </p>
      )}

      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Account</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {accountActions(user).map((item) => (
            <button
              key={item.payload.action}
              type="button"
              disabled={!actionsReady || busy}
              onClick={() => open(item)}
              className={
                item.typeEmail
                  ? 'focus-ring btn-sm rounded-lg border border-red-300 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-900/30'
                  : 'btn-secondary btn-sm'
              }
            >
              {item.button}
            </button>
          ))}
        </div>
      </div>

      {user.stripeCustomerId && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Payments</h3>
            <a
              className="focus-ring inline-flex items-center gap-1 rounded text-sm font-medium text-navy-600 hover:underline dark:text-navy-300"
              href={`https://dashboard.stripe.com/customers/${encodeURIComponent(user.stripeCustomerId)}`}
              target="_blank"
              rel="noreferrer"
            >
              Open in Stripe <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
          <div className="mt-2">
            <Payments user={user} disabled={!actionsReady || busy} onRefund={open} />
          </div>
        </div>
      )}

      {request && (
        <Confirm
          key={`${request.payload.action}-${request.payload.chargeId ?? ''}`}
          request={request}
          email={user.email}
          busy={busy}
          error={error}
          onCancel={() => open(null)}
          onConfirm={confirm}
        />
      )}
    </div>
  );
}
