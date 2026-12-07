#!/usr/bin/env node
// Local only: (re)creates the demo login engine-dev@example.test / localdemo123, Owner of "Example Wall Systems",
// with an active subscription. Safe to re-run, e.g. after `supabase db reset`.
// Usage: node scripts/seed-local-demo.mjs   (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY, else `supabase status`)
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

function statusEnv() {
  try {
    return Object.fromEntries(
      execSync('supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split('\n').map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
    );
  } catch {
    return {};
  }
}
const status = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? {} : statusEnv();
const url = process.env.SUPABASE_URL ?? status.API_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? status.SERVICE_ROLE_KEY;
if (!url || !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) {
  console.error(`Refusing to seed a non-local Supabase (${url ?? 'unknown'}).`);
  process.exit(1);
}
if (!key) {
  console.error('No service role key: set SUPABASE_SERVICE_ROLE_KEY or start local Supabase.');
  process.exit(1);
}

// After a reset PostgREST can keep a stale table list (PGRST205), so reload it before using the API.
const dbUrl = process.env.SUPABASE_DB_URL ?? status.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(dbUrl)) {
  console.error('Refusing to reload a non-local database.');
  process.exit(1);
}
// Storage buckets and their policies live in a script, not in the migrations, so a reset drops them.
const storageSql = new URL('../supabase/scripts/new-app-storage.sql', import.meta.url).pathname;
execSync(`psql "${dbUrl}" -q -v ON_ERROR_STOP=1 -f "${storageSql}"`, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' } });
execSync(`psql "${dbUrl}" -qc "NOTIFY pgrst, 'reload schema'"`, { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1000));

const admin = createClient(url, key, { auth: { persistSession: false } });
const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };

const email = 'engine-dev@example.test';
const password = 'localdemo123';
const orgName = 'Example Wall Systems';

const users = must(await admin.auth.admin.listUsers({ perPage: 1000 }), 'list users').users;
let user = users.find((u) => u.email === email);
// Only set the password on create: the local password policy rejects it on update.
if (user) must(await admin.auth.admin.updateUserById(user.id, { email_confirm: true }), 'update user');
else user = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }), 'create user').user;

// memberships.user_id references profiles, which the hosted signup flow creates; locally we make it.
must(await admin.from('profiles').upsert({ id: user.id, email, full_name: 'Engine Dev' }, { onConflict: 'id' }), 'profile');

// Org insert triggers create the default task and workflow columns.
// Phone and address are set so sign-in skips the "Company details" onboarding step.
const details = { phone_number: '(813) 555-0142', company_address: '4100 W Kennedy Blvd, Tampa, FL 33609' };
let org = must(await admin.from('organizations').select('id').eq('name', orgName).limit(1), 'find org')[0];
if (org) must(await admin.from('organizations').update(details).eq('id', org.id), 'update org');
else org = must(await admin.from('organizations').insert({ name: orgName, org_prefix: 'EWS', ...details }).select('id').single(), 'create org');

const member = must(await admin.from('memberships').select('id').eq('user_id', user.id).eq('organization_id', org.id), 'find membership')[0];
if (member) must(await admin.from('memberships').update({ role: 'Owner', status: 'Active' }).eq('id', member.id), 'update membership');
else must(await admin.from('memberships').insert({ user_id: user.id, organization_id: org.id, role: 'Owner', status: 'Active' }), 'membership');

// Older databases may predate the column trigger.
const cols = must(await admin.from('task_board_columns').select('id').eq('organization_id', org.id), 'task columns');
if (!cols.length) {
  must(await admin.from('task_board_columns').insert([
    { organization_id: org.id, name: 'To-Do', slug: 'todo', color: '#94A3B8', position: 0, is_default: true },
    { organization_id: org.id, name: 'In Progress', slug: 'in_progress', color: '#3B82F6', position: 1, is_default: true },
    { organization_id: org.id, name: 'Completed', slug: 'done', color: '#10B981', position: 2, is_default: true },
  ]), 'create task columns');
}

let plan = must(await admin.from('subscription_plans').select('id').eq('name', 'pro').limit(1), 'find plan')[0];
plan ??= must(await admin.from('subscription_plans').insert({
  name: 'pro', display_name: 'Pro (local)', price_per_month: 0, price_per_yearly: 0, is_active: true, sort_order: 0,
}).select('id').single(), 'create plan');

const yearOut = new Date(Date.now() + 365 * 864e5).toISOString();
const active = {
  plan_id: plan.id, stripe_subscription_status: 'active', is_active: true, access_blocked: false,
  current_period_end: yearOut, number_of_active_users: 1, billing_interval: 'Monthly', has_payment_method: true,
};
const sub = must(await admin.from('subscriptions').select('id').eq('organization_id', org.id).limit(1), 'find subscription')[0];
if (sub) must(await admin.from('subscriptions').update(active).eq('id', sub.id), 'update subscription');
else must(await admin.from('subscriptions').insert({ organization_id: org.id, ...active }), 'create subscription');

// Failed sign-ins from before the reset would otherwise lock the login out.
must(await admin.from('auth_rate_limits').delete().not('id', 'is', null), 'clear auth_rate_limits');

console.log(JSON.stringify({ email, password, userId: user.id, organizationId: org.id }));
