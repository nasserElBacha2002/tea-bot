import { config, hasMetaCritical } from './config.js';
import compositeFlowLoader from './loaders/composite-flow-loader.js';

/**
 * Rutas de salud y preflight (reduce tamaño de createApp para métricas de auditoría).
 * @param {import('express').Express} app
 */
export function registerAppHealthRoutes(app) {
  app.get('/', (req, res) => {
    res.json({
      ok: true,
      message: 'WhatsApp bot running',
    });
  });

  app.get('/health', (req, res) => {
    res.status(200).json({
      ok: true,
      service: 'whatsapp-bot',
      timestamp: new Date().toISOString(),
      environment: config.nodeEnv,
    });
  });

  app.get('/healthz', async (req, res) => {
    const timestamp = new Date().toISOString();
    let activePublishedFlow = false;
    try {
      const ids = await compositeFlowLoader.listPublishedFlowKeys();
      for (const flowId of ids) {
        try {
          const loaded = await compositeFlowLoader.loadActivePublished(flowId);
          if (loaded?.flow) {
            activePublishedFlow = true;
            break;
          }
        } catch (loadError) {
          // Continue looking for other usable published flows.
          console.warn('healthz: load flow failed', flowId, loadError?.message || loadError);
        }
      }
    } catch (listError) {
      // Keep the liveness response available with the active-flow check left false.
      console.warn('healthz: list flows failed', listError?.message || listError);
    }

    res.status(200).json({
      ok: true,
      timestamp,
      meta: {
        verifyTokenConfigured: Boolean(process.env.META_VERIFY_TOKEN),
        accessTokenConfigured: Boolean(process.env.META_ACCESS_TOKEN),
        phoneNumberIdConfigured: Boolean(process.env.META_PHONE_NUMBER_ID),
        criticalMetaPresent: hasMetaCritical(),
      },
      activePublishedFlow,
      nodeEnv: config.nodeEnv,
    });
  });
}