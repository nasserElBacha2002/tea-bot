/**
 * Caracterización del webhook Meta. El 3er argumento `deps` sustituye los mismos
 * colaboradores que en BASE_SHA importaba el módulo (flowEngine, webhookDedupe,
 * sendTextMessage); las rutas Express siguen llamando `receiveMessage(req, res)` sin deps.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { receiveMessage } from './webhook.controller.js';
import webhookDedupe from '../services/webhook-dedupe.service.js';

function mockRes() {
  const out = { statusCode: 200, body: null, ended: false };
  return {
    out,
    status(code) {
      out.statusCode = code;
      return this;
    },
    send(body) {
      out.body = body;
      out.ended = true;
      return this;
    },
    type() {
      return this;
    },
  };
}

function messagePayload(type, message) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        field: 'messages',
        value: { messages: [{ from: '549111', id: message.id || `mid-${type}`, type, ...message }] },
      }],
    }],
  };
}

function testDeps(overrides = {}) {
  return {
    flowEngine: {
      resolveIncomingMessage: overrides.resolveIncomingMessage || (async () => ({ reply: 'ok', currentNodeId: 'a' })),
    },
    webhookDedupe: overrides.webhookDedupe || {
      buildProviderMessageKey: webhookDedupe.buildProviderMessageKey.bind(webhookDedupe),
      isDuplicate: async () => false,
      markProcessed: async () => {},
    },
    sendTextMessage: overrides.sendTextMessage || (async () => {}),
  };
}

test('receiveMessage: objeto distinto responde NOT_WHATSAPP_EVENT sin motor', async () => {
  const engineCalls = [];
  const res = mockRes();
  await receiveMessage(
    { body: { object: 'other' } },
    res,
    testDeps({
      resolveIncomingMessage: async (p) => {
        engineCalls.push(p);
        return { reply: 'x', currentNodeId: 'a' };
      },
    }),
  );
  assert.equal(res.out.body, 'NOT_WHATSAPP_EVENT');
  assert.equal(engineCalls.length, 0);
});

test('receiveMessage: extrae texto de message type text', async () => {
  const texts = [];
  const res = mockRes();
  await receiveMessage({
    body: messagePayload('text', { text: { body: 'Hola mundo' } }),
  }, res, testDeps({
    resolveIncomingMessage: async ({ text }) => {
      texts.push(text);
      return { reply: 'ok', currentNodeId: 'n1' };
    },
  }));
  assert.deepEqual(texts, ['Hola mundo']);
  assert.equal(res.out.body, 'EVENT_RECEIVED');
});

test('receiveMessage: extrae button text', async () => {
  const texts = [];
  await receiveMessage({
    body: messagePayload('button', { button: { text: 'Confirmar' } }),
  }, mockRes(), testDeps({
    resolveIncomingMessage: async ({ text }) => {
      texts.push(text);
      return { reply: 'r', currentNodeId: null };
    },
  }));
  assert.deepEqual(texts, ['Confirmar']);
});

test('receiveMessage: interactive button_reply y list_reply', async () => {
  const texts = [];
  const deps = testDeps({
    resolveIncomingMessage: async ({ text }) => {
      texts.push(text);
      return { reply: 'r', currentNodeId: 'a' };
    },
  });
  await receiveMessage({
    body: messagePayload('interactive', {
      interactive: { type: 'button_reply', button_reply: { title: 'Btn' } },
    }),
  }, mockRes(), deps);
  await receiveMessage({
    body: messagePayload('interactive', {
      id: 'mid-list',
      interactive: { type: 'list_reply', list_reply: { title: 'Lista' } },
    }),
  }, mockRes(), deps);
  assert.deepEqual(texts, ['Btn', 'Lista']);
});

test('receiveMessage: tipo desconocido sin texto no invoca motor ni outbound', async () => {
  let engine = 0;
  let outbound = 0;
  await receiveMessage({
    body: messagePayload('audio', {}),
  }, mockRes(), testDeps({
    resolveIncomingMessage: async () => { engine += 1; return { reply: 'x' }; },
    sendTextMessage: async () => { outbound += 1; },
  }));
  assert.equal(engine, 0);
  assert.equal(outbound, 0);
});

test('receiveMessage: buildProviderMessageKey se invoca aunque no haya texto procesable', async () => {
  let keyBuildCalls = 0;
  await receiveMessage({
    body: messagePayload('audio', { id: 'aud-1' }),
  }, mockRes(), testDeps({
    webhookDedupe: {
      buildProviderMessageKey: (provider, messageId) => {
        keyBuildCalls += 1;
        assert.equal(provider, 'meta');
        assert.equal(messageId, 'aud-1');
        return webhookDedupe.buildProviderMessageKey(provider, messageId);
      },
      isDuplicate: async () => {
        throw new Error('isDuplicate no debe invocarse sin texto');
      },
      markProcessed: async () => {
        throw new Error('markProcessed no debe invocarse sin texto');
      },
    },
  }));
  assert.equal(keyBuildCalls, 1);
});

test('receiveMessage: interactive sin subtype conocido no procesa', async () => {
  let engine = 0;
  await receiveMessage({
    body: messagePayload('interactive', {
      interactive: { type: 'nfm_reply', nfm_reply: { body: 'x' } },
    }),
  }, mockRes(), testDeps({
    resolveIncomingMessage: async () => { engine += 1; return { reply: 'x' }; },
  }));
  assert.equal(engine, 0);
});

test('receiveMessage: ignora changes que no son messages', async () => {
  let engine = 0;
  await receiveMessage({
    body: {
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'account_update', value: {} }] }],
    },
  }, mockRes(), testDeps({
    resolveIncomingMessage: async () => { engine += 1; return { reply: 'x' }; },
  }));
  assert.equal(engine, 0);
});

test('receiveMessage: procesa múltiples mensajes en orden', async () => {
  const order = [];
  const outbounds = [];
  await receiveMessage({
    body: {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            messages: [
              { from: '1', id: 'm1', type: 'text', text: { body: 'first' } },
              { from: '2', id: 'm2', type: 'text', text: { body: 'second' } },
            ],
          },
        }],
      }],
    },
  }, mockRes(), testDeps({
    resolveIncomingMessage: async ({ text }) => {
      order.push(text);
      return { reply: `r:${text}`, currentNodeId: 'a' };
    },
    sendTextMessage: async ({ message }) => { outbounds.push(message); },
  }));
  assert.deepEqual(order, ['first', 'second']);
  assert.deepEqual(outbounds, ['r:first', 'r:second']);
});

test('receiveMessage: dedupe marca antes de motor y duplicado no reprocesa', async () => {
  const marks = [];
  const sideEffectOrder = [];
  let engine = 0;
  const body = messagePayload('text', { id: 'dup-1', text: { body: 'hola' } });
  const dedupe = {
    buildProviderMessageKey: webhookDedupe.buildProviderMessageKey.bind(webhookDedupe),
    isDuplicate: async () => {
      sideEffectOrder.push('isDuplicate');
      return marks.length > 0;
    },
    markProcessed: async () => {
      sideEffectOrder.push('markProcessed');
      marks.push(1);
    },
  };
  const deps = testDeps({
    webhookDedupe: dedupe,
    resolveIncomingMessage: async () => {
      sideEffectOrder.push('engine');
      engine += 1;
      return { reply: 'ok', currentNodeId: 'a' };
    },
    sendTextMessage: async () => {
      sideEffectOrder.push('outbound');
    },
  });
  await receiveMessage({ body }, mockRes(), deps);
  await receiveMessage({ body }, mockRes(), deps);
  assert.equal(marks.length, 1);
  assert.equal(engine, 1);
  assert.deepEqual(sideEffectOrder, [
    'isDuplicate',
    'markProcessed',
    'engine',
    'outbound',
    'isDuplicate',
  ]);
});

test('receiveMessage: mensaje válido se procesa antes de un change que falla al iterar', async () => {
  const engineCalls = [];
  const body = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [
        {
          field: 'messages',
          value: {
            messages: [{ from: '1', id: 'early', type: 'text', text: { body: 'first' } }],
          },
        },
        {
          field: 'messages',
          value: {
            get messages() {
              throw new Error('invalid change');
            },
          },
        },
      ],
    }],
  };
  const res = mockRes();
  await receiveMessage({ body }, res, testDeps({
    resolveIncomingMessage: async ({ text }) => {
      engineCalls.push(text);
      return { reply: 'r', currentNodeId: 'a' };
    },
  }));
  assert.deepEqual(engineCalls, ['first']);
  assert.equal(res.out.body, 'EVENT_RECEIVED');
});

test('receiveMessage: error del motor responde 200 EVENT_RECEIVED', async () => {
  const res = mockRes();
  await receiveMessage({
    body: messagePayload('text', { text: { body: 'x' } }),
  }, res, testDeps({
    resolveIncomingMessage: async () => { throw new Error('engine down'); },
  }));
  assert.equal(res.out.body, 'EVENT_RECEIVED');
});

test('receiveMessage: error outbound aún responde 200 EVENT_RECEIVED', async () => {
  const res = mockRes();
  await receiveMessage({
    body: messagePayload('text', { text: { body: 'x' } }),
  }, res, testDeps({
    resolveIncomingMessage: async () => ({ reply: 'ok', currentNodeId: 'a' }),
    sendTextMessage: async () => { throw new Error('send fail'); },
  }));
  assert.equal(res.out.body, 'EVENT_RECEIVED');
});