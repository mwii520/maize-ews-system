/*
 * smoke_test.js - checks the HTTP API end to end.
 * =================================================
 * Run it with the backend already running:
 *
 *     node server.js          (in one terminal)
 *     node smoke_test.js      (in another)
 *
 * It signs in, exercises the account, store, stack and history
 * endpoints, and prints one line per check. Exit code 1 means
 * something failed, so it can be used in CI.
 *
 * Environment: API_URL (default http://127.0.0.1:3000)
 */

const API = process.env.API_URL || 'http://127.0.0.1:3000';

let passed = 0;
const failures = [];

async function check(name, fn) {
  try {
    const info = await fn();
    passed += 1;
    console.log(`  ok    ${name}${info ? ' - ' + info : ''}`);
  } catch (e) {
    failures.push(name);
    console.log(`  FAIL  ${name} - ${e.message}`);
  }
}

function req(method, path, { token, body } = {}) {
  return fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (r) => {
    const data = await r.json().catch(() => null);
    return { status: r.status, data };
  });
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const stamp = Date.now();

async function main() {
  console.log(`API: ${API}\n`);

  let token = null;
  let adminToken = null;

  await check('health is up', async () => {
    const { status, data } = await req('GET', '/api/health');
    expect(status === 200 && data.db === 'up', `status ${status}`);
    return 'db up';
  });

  await check('profile requires a token', async () => {
    const { status } = await req('GET', '/api/profile');
    expect(status === 401, `expected 401, got ${status}`);
    return '401';
  });

  await check('login as admin', async () => {
    const { status, data } = await req('POST', '/api/auth/login',
      { body: { username: 'admin', password: 'admin123' } });
    expect(status === 200 && data.token, `status ${status}: ${JSON.stringify(data)}`);
    adminToken = data.token;
    return data.user.username;
  });

  await check('wrong password is rejected', async () => {
    const { status } = await req('POST', '/api/auth/login',
      { body: { username: 'admin', password: 'nope' } });
    expect(status === 401, `expected 401, got ${status}`);
    return '401';
  });

  // One fixed account, so repeated runs do not pile up rows.
  await check('register or sign in the smoke-test account', async () => {
    const body = { username: 'smoke_tester', password: 'secret1',
                   full_name: 'API Smoke Test' };
    let { status, data } = await req('POST', '/api/auth/register', { body });
    if (status === 409) {
      ({ status, data } = await req('POST', '/api/auth/login',
        { body: { username: body.username, password: body.password } }));
    }
    expect(status === 201 || status === 200, `status ${status}: ${JSON.stringify(data)}`);
    expect(data.token, 'no token');
    token = data.token;
    return data.user.username;
  });

  await check('duplicate username is rejected', async () => {
    const { status } = await req('POST', '/api/auth/register',
      { body: { username: 'smoke_tester', password: 'secret1' } });
    expect(status === 409, `expected 409, got ${status}`);
    return '409';
  });

  await check('self-register as ADMIN is blocked', async () => {
    const { status } = await req('POST', '/api/auth/register', {
      body: { username: 'smoke_boss', password: 'secret1', role: 'ADMIN' },
    });
    expect(status === 403, `expected 403, got ${status}`);
    return '403';
  });

  await check('profile returns counts', async () => {
    const { status, data } = await req('GET', '/api/profile', { token });
    expect(status === 200, `status ${status}`);
    expect(typeof data.counts.stores === 'number', 'no store count');
    expect(typeof data.counts.stacks === 'number', 'no stack count');
    return `${data.counts.stores} stores, ${data.counts.stacks} stacks`;
  });

  let storeId = null;
  await check('add a store', async () => {
    const { status, data } = await req('POST', '/api/stores', {
      token,
      body: { name: `Smoke store ${stamp}`, location: 'Test site',
              capacity_bags: 100 },
    });
    expect(status === 201, `status ${status}: ${JSON.stringify(data)}`);
    storeId = data.store_id;
    expect(data.total_stores > 0, 'store count did not rise');
    return `store ${storeId}, total ${data.total_stores}`;
  });

  let stackId = null;
  await check('add a stack to the store', async () => {
    const { status, data } = await req('POST', `/api/stores/${storeId}/stacks`, {
      token, body: { label: 'Smoke stack', bag_count: 10 },
    });
    expect(status === 201, `status ${status}: ${JSON.stringify(data)}`);
    stackId = data.stack_id;
    const store = data.stores.find(s => s.store_id === storeId);
    expect(store.stacks.length === 1, 'stack not listed under its store');
    return `stack ${stackId}`;
  });

  await check('rename the stack', async () => {
    const { status, data } = await req('PUT', `/api/stacks/${stackId}`, {
      token, body: { label: 'Smoke stack renamed' },
    });
    expect(status === 200, `status ${status}`);
    const store = data.stores.find(s => s.store_id === storeId);
    expect(store.stacks[0].label === 'Smoke stack renamed', 'label unchanged');
    return 'renamed';
  });

  await check('delete the stack', async () => {
    const { status } = await req('DELETE', `/api/stacks/${stackId}`, { token });
    expect(status === 200, `status ${status}`);
    return 'deleted';
  });

  await check('delete the store', async () => {
    const { status } = await req('DELETE', `/api/stores/${storeId}`, { token });
    expect(status === 200, `status ${status}`);
    return 'deleted';
  });

  await check('stores are read-only without a token', async () => {
    const { status } = await req('GET', '/api/stores');
    expect(status === 401, `expected 401, got ${status}`);
    return '401';
  });

  await check('history returns readings', async () => {
    const { status, data } = await req('GET', '/api/history?limit=10', { token });
    expect(status === 200, `status ${status}`);
    expect(Array.isArray(data.rows), 'rows missing');
    return `${data.rows.length}/${data.total} readings`;
  });

  await check('history filter by risk level', async () => {
    const { status, data } = await req('GET', '/api/history?risk=HIGH', { token });
    expect(status === 200, `status ${status}`);
    expect(data.rows.every(r => r.risk_level === 'HIGH'), 'filter ignored');
    return `${data.rows.length} HIGH`;
  });

  await check('history rejects an unknown risk filter', async () => {
    const { status, data } = await req('GET', '/api/history?risk=BOGUS', { token });
    expect(status === 400, `expected 400, got ${status} ${JSON.stringify(data)}`);
    return '400';
  });

  await check('alerts endpoint is readable without a token', async () => {
    const { status, data } = await req('GET', '/api/alerts');
    expect(status === 200 && Array.isArray(data), `status ${status}`);
    return `${data.length} alerts`;
  });

  await check('resolving an alert records the user', async () => {
    const { data: alerts } = await req('GET', '/api/alerts?status=ACTIVE');
    if (!alerts.length) return 'no active alerts to resolve (skipped)';
    const { status, data } = await req('POST', '/api/alerts/resolve', {
      token, body: { alert_id: alerts[0].alert_id, status: 'CONFIRMED',
                     note: 'smoke test' },
    });
    expect(status === 200, `status ${status}`);
    const { data: after } = await req('GET', '/api/alerts?status=CONFIRMED');
    expect(after[0].resolved_by_name, 'resolver name not joined');
    return `resolved by ${after[0].resolved_by_name}`;
  });

  await check('reset is admin-only', async () => {
    const { status } = await req('POST', '/api/reset', { token });
    expect(status === 403, `expected 403, got ${status}`);
    return '403 for a non-admin';
  });

  await check('public status endpoint still works', async () => {
    const { status } = await req('GET', '/api/latest');
    expect(status === 200, `status ${status}`);
    return 'ok';
  });

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('Failed: ' + failures.join(', '));
    process.exit(1);
  }
}

main().catch(e => {
  console.error('Could not reach the API at ' + API + ': ' + e.message);
  process.exit(1);
});
