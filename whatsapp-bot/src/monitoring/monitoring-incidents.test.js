import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../config.js';
import { MonitoringService } from './monitoring.service.js';

test('incident history propagates database configuration failures', async (t) => {
  const previous = process.env.CONVERSATION_DB_ENABLED;
  const previousServer = process.env.DB_SERVER;
  process.env.CONVERSATION_DB_ENABLED = 'true';
  delete process.env.DB_SERVER;
  t.after(() => {
    if (previous === undefined) delete process.env.CONVERSATION_DB_ENABLED;
    else process.env.CONVERSATION_DB_ENABLED = previous;
    if (previousServer === undefined) delete process.env.DB_SERVER;
    else process.env.DB_SERVER = previousServer;
  });

  const service = new MonitoringService();
  await assert.rejects(service.getIncidents(), /Faltan variables de SQL Server: DB_SERVER/);
});

test('scheduled alerts run without depending on incident history', async (t) => {
  const previous = config.monitoringEnabled;
  const previousTwilio = config.monitoringTwilioEnabled;
  config.monitoringEnabled = true;
  config.monitoringTwilioEnabled = false;
  t.after(() => {
    config.monitoringEnabled = previous;
    config.monitoringTwilioEnabled = previousTwilio;
  });

  const service = new MonitoringService();
  const failure = new Error('incident history unavailable');
  const history = t.mock.method(service, 'getIncidents', async () => { throw failure; });
  t.mock.method(service, 'getBotHealth', async () => ({ database: { ok: true } }));
  t.mock.method(service, 'getMessageActivity', async () => null);
  t.mock.method(service, 'getJobs', async () => ({}));
  const alerts = t.mock.method(service, 'applyAlerts', async () => {});

  await assert.rejects(service.getOverview(), (error) => error === failure);
  await service.runScheduledTick();
  assert.equal(history.mock.callCount(), 1);
  assert.equal(alerts.mock.callCount(), 1);
});
