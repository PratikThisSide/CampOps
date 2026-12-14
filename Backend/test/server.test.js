const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { createApp } = require('../server');

async function startServer(db, t) {
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('POST /api/requests rejects incomplete input without querying the database', async (t) => {
  let queryCount = 0;
  const db = { query() { queryCount += 1; } };
  const baseUrl = await startServer(db, t);

  const response = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ building: 'IT' }),
  });

  assert.equal(response.status, 400);
  assert.equal(queryCount, 0);
});

test('POST /api/requests rejects values with the wrong type, whitespace, or excessive length', async (t) => {
  let queryCount = 0;
  const db = { query() { queryCount += 1; } };
  const baseUrl = await startServer(db, t);

  const response = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ building: '   ', room_number: 123, description: 'x'.repeat(2001) }),
  });

  assert.equal(response.status, 400);
  assert.deepEqual((await response.json()).fields, ['building', 'room_number', 'description']);
  assert.equal(queryCount, 0);
});

test('POST /api/requests returns a client error for malformed JSON', async (t) => {
  const baseUrl = await startServer({ query() { assert.fail('database must not be queried'); } }, t);

  const response = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{invalid json',
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { message: 'Request body must contain valid JSON.' });
});

test('POST /api/requests links the inserted request to the looked-up user', async (t) => {
  const calls = [];
  const db = {
    query(sql, params, callback) {
      calls.push({ sql, params });
      if (sql.includes('SELECT user_id')) {
        callback(null, [{ user_id: 42 }]);
        return;
      }
      callback(null, { insertId: 123 });
    },
  };
  const baseUrl = await startServer(db, t);

  const response = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ building: '  IT  ', room_number: ' 204 ', description: ' Broken light ' }),
  });

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    message: 'Request submitted successfully.',
    requestId: 123,
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].params, [42, 'IT', '204', 'Broken light', 1]);
  assert.match(calls[1].sql, /INSERT INTO requests \(user_id, building, room_number, description, status_id\)/);
});

test('POST /api/requests returns 404 when the user lookup finds no match', async (t) => {
  let queryCount = 0;
  const db = {
    query(sql, params, callback) {
      queryCount += 1;
      callback(null, []);
    },
  };
  const baseUrl = await startServer(db, t);

  const response = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ building: 'IT', room_number: '204', description: 'Broken light' }),
  });

  assert.equal(response.status, 404);
  assert.equal(queryCount, 1);
});
