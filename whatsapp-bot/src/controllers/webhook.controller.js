import { config } from '../config.js';
import flowEngine from '../services/flow-engine.service.js';
import webhookDedupe from '../services/webhook-dedupe.service.js';
import { sendTextMessage } from '../services/whatsapp.service.js';
import {
  extractTextFromMetaMessage,
  iterateMetaInboundMessages,
} from '../services/meta-inbound-payload.js';
import { createPerfContext, logPerf, maskId, nowMs, roundMs } from '../utils/perf-timer.js';

const defaultReceiveMessageDeps = () => ({
  flowEngine,
  webhookDedupe,
  sendTextMessage,
});

/**
 * Verifica el token del webhook enviado por Meta.
 */
export const verifyWebhook = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === config.metaVerifyToken) {
    console.log('✅ Webhook verificado correctamente');
    return res.status(200).send(challenge);
  }
  console.warn('❌ Token de verificación no coincide');
  return res.sendStatus(403);
};

async function processMetaInboundMessage(item, deps) {
  const { flowEngine: engine, webhookDedupe: dedupe, sendTextMessage: sendOutbound } = deps;
  const { from, userId, type, messageId, message } = item;
  const dedupeKey = dedupe.buildProviderMessageKey('meta', messageId);
  const text = extractTextFromMetaMessage(message);
  if (!text) return;

  const messageStart = nowMs();
  const perfContext = createPerfContext({
    channel: 'meta',
    flowId: 'default',
    userIdMasked: maskId(userId),
    messageIdMasked: maskId(messageId),
    inboundLength: text.length,
  });

  if (dedupeKey && (await dedupe.isDuplicate(dedupeKey, perfContext))) {
    console.log(
      `[WebhookInbound] provider=meta flowId=default userId=${userId} messageId=${messageId} duplicate=true action=ignored`,
    );
    perfContext.add('duplicate', true);
    perfContext.add('totalMs', roundMs(nowMs() - messageStart));
    logPerf('meta_webhook_message', perfContext.toJSON());
    return;
  }

  if (dedupeKey) {
    await dedupe.markProcessed(dedupeKey, perfContext);
  }

  console.log(
    `[WebhookInbound] provider=meta flowId=default userId=${userId} messageId=${messageId} duplicate=false type=${type}`,
  );

  const engineStart = nowMs();
  const result = await engine.resolveIncomingMessage({ userId, text, perfContext });
  perfContext.add('engineMs', roundMs(nowMs() - engineStart));

  const outboundStart = nowMs();
  await sendOutbound({ to: from, message: result.reply });
  perfContext.add('outboundSendMs', roundMs(nowMs() - outboundStart));
  perfContext.add('replyLength', result.reply?.length || 0);
  perfContext.add('nodeId', result.currentNodeId || null);
  perfContext.add('duplicate', false);
  perfContext.add('totalMs', roundMs(nowMs() - messageStart));
  logPerf('meta_webhook_message', perfContext.toJSON());
}

/**
 * Recibe y procesa los eventos entrantes de WhatsApp.
 * @param {object} req
 * @param {object} res
 * @param {ReturnType<typeof defaultReceiveMessageDeps>} [deps]
 */
export const receiveMessage = async (req, res, deps = defaultReceiveMessageDeps()) => {
  const requestStart = nowMs();
  try {
    const { body } = req;
    if (body?.object !== 'whatsapp_business_account') {
      return res.status(200).send('NOT_WHATSAPP_EVENT');
    }

    for (const item of iterateMetaInboundMessages(body)) {
      await processMetaInboundMessage(item, deps);
    }

    logPerf('meta_webhook_request', {
      totalMs: roundMs(nowMs() - requestStart),
      entryCount: (body.entry || []).length,
    });
    return res.status(200).send('EVENT_RECEIVED');
  } catch (error) {
    console.error('❌ Error crítico en el controlador del webhook:', error.message);
    logPerf('meta_webhook_error', {
      totalMs: roundMs(nowMs() - requestStart),
      error: error.message,
    }, { force: true });
    return res.status(200).send('EVENT_RECEIVED');
  }
};