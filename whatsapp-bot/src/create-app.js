import express from 'express';
import { config } from './config.js';
import { createCorsMiddleware } from './cors-middleware.js';
import webhookRouter from './routes/webhook.routes.js';
import twilioWebhookRouter from './routes/twilio-webhook.routes.js';
import authRouter from './routes/auth.routes.js';
import flowAdminRouter from './routes/flow-admin.routes.js';
import simulatorRouter from './routes/simulator.routes.js';
import conversationsRouter from './routes/conversations.routes.js';
import devConversationsRouter from './routes/dev-conversations.routes.js';
import flowManagementRouter from './routes/flow-management.routes.js';
import monitoringRouter from './routes/monitoring.routes.js';
import outboundMediaRouter from './routes/outbound-media.routes.js';
import { registerAppHealthRoutes } from './create-app-health.js';
import {
  rememberUrlencodedBody,
  twilioWebhookBodyError,
} from './middleware/verify-twilio-signature.js';

/**
 * Misma pila HTTP del proceso. No valida el entorno, no abre puerto
 * y no arranca workers.
 */
export function createApp() {
  const app = express();
  if (config.trustProxy) {
    const hops = Number(config.trustProxyHops || 1);
    app.set('trust proxy', Number.isInteger(hops) && hops > 0 ? hops : 1);
  }
  const JSON_BODY_LIMIT = process.env.EXPRESS_JSON_LIMIT ?? '2mb';
  const SIMULATOR_JSON_LIMIT = process.env.SIMULATOR_JSON_LIMIT ?? '24mb';
  const INBOX_JSON_LIMIT = process.env.INBOX_JSON_LIMIT ?? SIMULATOR_JSON_LIMIT;

  app.use(createCorsMiddleware());
  app.use('/api/conversations', express.json({ limit: INBOX_JSON_LIMIT }));
  app.use('/api/simulator', express.json({ limit: SIMULATOR_JSON_LIMIT }));
  app.use('/api/simulator', simulatorRouter);
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(express.urlencoded({
    extended: false,
    limit: JSON_BODY_LIMIT,
    verify: rememberUrlencodedBody,
  }));

  app.use('/webhook', webhookRouter);
  app.use('/webhooks/twilio', twilioWebhookRouter);
  app.use('/media', outboundMediaRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/flows', flowAdminRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/dev/conversations', devConversationsRouter);
  app.use('/api/flow-management', flowManagementRouter);
  app.use('/api/monitoring', monitoringRouter);

  registerAppHealthRoutes(app);

  app.use(twilioWebhookBodyError);
  return app;
}
