import http from 'node:http';
import express from 'express';
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveClientIp, normalizeIp } from './client-ip.js';

test('normalizeIp convierte IPv4-mapped', () => {
  assert.equal(normalizeIp('::ffff:203.0.113.10'), '203.0.113.10');
});

test('resolveClientIp sin trust proxy ignora cabecera falsificada', async () => {
  const app = express();
  app.get('/ip', (req, res) => {
    res.json({ ip: resolveClientIp(req) });
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const ip = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: '/ip',
        headers: { 'X-Forwarded-For': '198.51.100.99' },
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString()).ip));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(ip, '127.0.0.1');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('con trust proxy restrictivo Express define req.ip desde XFF', async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.get('/ip', (req, res) => {
    res.json({ ip: resolveClientIp(req), expressIp: req.ip });
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const body = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: '/ip',
        headers: { 'X-Forwarded-For': '198.51.100.50, 10.0.0.1' },
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString())));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(body.ip, body.expressIp);
    assert.ok(typeof body.ip === 'string' && body.ip.length > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});