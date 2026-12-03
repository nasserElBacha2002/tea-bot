/**
 * Reprocesa inbound Twilio que quedaron en DEAD_LETTER (p. ej. incidente dbQuery).
 * Obtiene el cuerpo desde la API de Twilio, reencola la fila y ejecuta settleTwilioInbound.
 *
 *   node scripts/replay-incident-dead-letters.js
 *   TB_REPLAY_INCIDENT_CONFIRM=yes node scripts/replay-incident-dead-letters.js --execute
 */
import { pathToFileURL } from 'node:url';
import '../src/config.js';
import { query } from '../src/db/index.js';
import { settleTwilioInbound } from '../src/services/twilio-inbound-settlement.service.js';
import { requeueDeadLetter } from '../src/monitoring/webhook-events.service.js';
import conversationMessageRepository from '../src/repositories/conversation-message.repository.js';
import {
  fetchTwilioMessage,
  twilioMessageToWebhookBody,
} from './replay-incident-dead-letters-lib.js';

const execute = process.argv.includes('--execute');
const flowId = process.env.TB_REPLAY_FLOW_ID || 'main-menu';
const errorNeedle = (process.env.TB_REPLAY_ERROR_NEEDLE || 'dbQuery is not a function').toLowerCase();

async function listCandidateDeadLetters() {
  const { rows } = await query(
    `SELECT id, provider_message_id, attempts, error_message, received_at, status
     FROM dbo.provider_webhook_events
     WHERE status = N'DEAD_LETTER'
       AND provider = N'twilio'
       AND event_type = N'inbound'
     ORDER BY received_at ASC`,
  );
  return rows.filter((row) => String(row.error_message || '').toLowerCase().includes(errorNeedle));
}

async function inboundAlreadyPersisted(messageSid) {
  const existing = await conversationMessageRepository.findByProviderMessageId('twilio', messageSid);
  return Boolean(existing);
}

export async function replayOneDeadLetter(row, { dryRun = true } = {}) {
  const messageSid = row.provider_message_id;
  const summary = {
    id: row.id,
    messageSid,
    receivedAt: row.received_at,
    action: dryRun ? 'dry_run' : 'replayed',
    skipped: false,
    reason: null,
  };

  if (await inboundAlreadyPersisted(messageSid)) {
    summary.skipped = true;
    summary.reason = 'already_persisted';
    return summary;
  }

  if (dryRun) {
    summary.reason = 'would_replay';
    return summary;
  }

  const twilioMsg = await fetchTwilioMessage(messageSid);
  const webhookBody = twilioMessageToWebhookBody(twilioMsg);

  const requeued = await requeueDeadLetter(row.id);
  if (!requeued.stateChangedToFailed) {
    summary.skipped = true;
    summary.reason = 'requeue_failed';
    return summary;
  }

  const result = await settleTwilioInbound({ flowId, body: webhookBody });
  if (result.httpStatus !== 200) {
    summary.skipped = true;
    summary.reason = `settle_http_${result.httpStatus}`;
    return summary;
  }

  const persisted = await inboundAlreadyPersisted(messageSid);
  summary.persisted = persisted;
  if (!persisted) {
    summary.skipped = true;
    summary.reason = 'not_persisted_after_replay';
  }
  return summary;
}

async function main() {
  const candidates = await listCandidateDeadLetters();
  console.log(JSON.stringify({
    mode: execute ? 'execute' : 'dry_run',
    flowId,
    errorNeedle,
    count: candidates.length,
  }));

  if (!execute) {
    for (const row of candidates) {
      const line = await replayOneDeadLetter(row, { dryRun: true });
      console.log(JSON.stringify(line));
    }
    console.log('\nSin --execute no se modifica nada. Para prod: TB_REPLAY_INCIDENT_CONFIRM=yes');
    process.exit(0);
  }

  if (String(process.env.TB_REPLAY_INCIDENT_CONFIRM || '').trim() !== 'yes') {
    console.error('Bloqueado: defina TB_REPLAY_INCIDENT_CONFIRM=yes');
    process.exit(2);
  }

  let ok = 0;
  let skipped = 0;
  for (const row of candidates) {
    try {
      const line = await replayOneDeadLetter(row, { dryRun: false });
      console.log(JSON.stringify(line));
      if (line.skipped) skipped += 1;
      else ok += 1;
    } catch (error) {
      skipped += 1;
      console.log(JSON.stringify({
        id: row.id,
        messageSid: row.provider_message_id,
        skipped: true,
        reason: 'error',
        error: error?.message || String(error),
      }));
    }
  }
  console.log(JSON.stringify({ ok, skipped, total: candidates.length }));
  process.exit(skipped > 0 && ok === 0 ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}