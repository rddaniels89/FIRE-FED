/* eslint-env node */
import { sendError, sendJson } from '../stripe/_shared.js';
import { getSupabaseAdmin, isAdminUser, noStore, planOf, requireAdmin } from './_admin.js';

/**
 * GET /api/admin/overview
 *
 * Accounts, plan state, newsletter choice and recent admin actions. It never
 * selects a scenario's contents: salaries, balances and plans stay out of it.
 */

const PAGE = 1000;
export const MAX_USERS = 10000;

async function listAllUsers(supabaseAdmin) {
  const users = [];
  for (let page = 1; users.length < MAX_USERS; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw error;
    const batch = data?.users ?? [];
    users.push(...batch);
    // An empty page, not a short one, is the end: the server may cap a page
    // below the size asked for.
    if (batch.length === 0 || (data.total > 0 && users.length >= data.total)) {
      return { users, truncated: false };
    }
  }
  return { users: users.slice(0, MAX_USERS), truncated: true };
}

/** PostgREST returns at most a page of rows, so an unpaged read would silently miss some. */
async function selectAll(supabaseAdmin, table, columns, orderBy) {
  const rows = [];
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from(table)
      .select(columns)
      .order(orderBy)
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
}

function isoOrNull(value) {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export function toAdminUser(user, subscription, scenarioCount) {
  return {
    id: user.id,
    email: user.email || '',
    createdAt: user.created_at ?? null,
    lastSignInAt: user.last_sign_in_at ?? null,
    confirmed: Boolean(user.email_confirmed_at),
    isAdmin: isAdminUser(user),
    plan: planOf({ user, subscription }),
    subscriptionStatus: subscription?.status ?? null,
    cancelAtPeriodEnd: Boolean(subscription?.cancel_at_period_end),
    currentPeriodEnd: subscription?.current_period_end ?? null,
    stripeCustomerId: subscription?.stripe_customer_id ?? null,
    newsletter: user.user_metadata?.newsletter_opt_in === true,
    newsletterAt: isoOrNull(user.user_metadata?.newsletter_opt_in_at),
    scenarioCount,
  };
}

async function loadActions(supabaseAdmin) {
  const { data, error } = await supabaseAdmin
    .from('admin_actions')
    .select('id,created_at,action,target_user_id,outcome,detail')
    .order('created_at', { ascending: false })
    .limit(20);
  // Missing table: supabase-admin-schema.sql has not been run yet.
  if (error && ['42P01', 'PGRST205'].includes(error.code)) return { ready: false, actions: [] };
  if (error) throw error;
  return { ready: true, actions: data ?? [] };
}

export async function buildOverview(supabaseAdmin) {
  const [{ users, truncated }, subscriptions, scenarios, log] = await Promise.all([
    listAllUsers(supabaseAdmin),
    selectAll(supabaseAdmin, 'subscriptions', '*', 'user_id'),
    selectAll(supabaseAdmin, 'scenarios', 'id,user_id,updated_at', 'id'),
    loadActions(supabaseAdmin),
  ]);

  const subscriptionByUser = new Map(subscriptions.map((row) => [row.user_id, row]));
  const scenarioCounts = new Map();
  let lastScenarioSavedAt = null;
  for (const row of scenarios) {
    scenarioCounts.set(row.user_id, (scenarioCounts.get(row.user_id) ?? 0) + 1);
    if (row.updated_at && (!lastScenarioSavedAt || Date.parse(row.updated_at) > Date.parse(lastScenarioSavedAt))) {
      lastScenarioSavedAt = row.updated_at;
    }
  }

  return {
    users: users
      .map((u) => toAdminUser(u, subscriptionByUser.get(u.id), scenarioCounts.get(u.id) ?? 0))
      .sort((a, b) => Date.parse(b.createdAt ?? 0) - Date.parse(a.createdAt ?? 0)),
    truncated,
    lastScenarioSavedAt,
    actionsReady: log.ready,
    actions: log.actions,
  };
}

export default async function handler(req, res) {
  noStore(res);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  try {
    await requireAdmin(req);
    return sendJson(res, 200, await buildOverview(getSupabaseAdmin()));
  } catch (error) {
    return sendError(res, error);
  }
}
