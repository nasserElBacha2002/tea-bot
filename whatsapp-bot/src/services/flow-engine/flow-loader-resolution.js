import flowDocumentService from '../flow-document.service.js';
import compositeFlowLoader from '../../loaders/composite-flow-loader.js';
import flowLoader from '../../utils/flow-loader.js';
import { compileFlow } from '../../utils/compile-flow.js';
import { nowMs, roundMs } from '../../utils/perf-timer.js';

export function resolveSimulatorFlowOverride(session, perfContext, startMs = nowMs()) {
  if (!session?.simulatorFlowOverride) return null;
  const override = session.simulatorFlowOverride;
  perfContext?.add?.('flowSource', 'session_override');
  perfContext?.add?.('flowCacheHit', true);
  perfContext?.add?.('getFlowMs', roundMs(nowMs() - startMs));
  return {
    flow: override,
    compiled: compileFlow(override),
  };
}

export async function resolveDraftFlow(flowId, perfContext, startMs = nowMs()) {
  const draft = await flowDocumentService.getDraft(flowId);
  if (!draft) throw new Error(`[FlowEngine] Draft "${flowId}" no encontrado en DB.`);
  perfContext?.add?.('flowSource', 'draft_repo');
  perfContext?.add?.('flowCacheHit', false);
  perfContext?.add?.('getFlowMs', roundMs(nowMs() - startMs));
  return {
    flow: draft,
    compiled: compileFlow(draft),
  };
}

export async function resolvePublishedFlow(flowId, perfContext, startMs = nowMs()) {
  const hasCache = flowLoader.hasFlow(flowId);
  const published = await flowLoader.getFlow(flowId);
  if (!published) {
    const loaded = await compositeFlowLoader.loadActivePublished(flowId);
    if (!loaded?.flow) throw new Error(`[FlowEngine] Published "${flowId}" no encontrado.`);
    perfContext?.add?.('flowSource', `published_${loaded.source?.storage || 'fallback'}`);
    perfContext?.add?.('flowCacheHit', false);
    perfContext?.add?.('getFlowMs', roundMs(nowMs() - startMs));
    return {
      flow: loaded.flow,
      compiled: compileFlow(loaded.flow),
    };
  }
  perfContext?.add?.('flowSource', 'published_loader_cache');
  perfContext?.add?.('flowCacheHit', hasCache);
  perfContext?.add?.('getFlowMs', roundMs(nowMs() - startMs));
  return {
    flow: published,
    compiled: flowLoader.getCompiledFlow(flowId) || compileFlow(published),
  };
}