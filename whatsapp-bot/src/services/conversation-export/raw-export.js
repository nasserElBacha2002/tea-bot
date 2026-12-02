import googleSheetsService from '../googleSheets.service.js';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { config } from '../../config.js';

async function confirmOrFailRawExport(ledgerForRaw, rawEventKey, conversationId, rawRes, rawErr) {
  if (!ledgerForRaw?.id) return;
  if (rawErr) {
    await conversationSheetExportRepository.updateRawExportState(ledgerForRaw.id, {
      rawExportStatus: 'failed',
      rawExportKey: rawEventKey,
    });
    console.warn(`[ConversationExport] raw_export_failed conversationId=${conversationId || '—'} reason=${rawErr.message}`);
    return;
  }
  if (!rawRes?.skipped) {
    await conversationSheetExportRepository.updateRawExportState(ledgerForRaw.id, {
      rawExportStatus: 'confirmed',
      rawExportKey: rawEventKey,
    });
  }
}

export async function appendRawExportIfNeeded(input) {
  const { userId, finalStatus, context, session, conversationId, nowIso, formatted, sheetsEnabled } = input;
  const rawTab = String(config.googleSheetsRawTabName || '').trim();
  const rawEventKey = conversationId
    ? `raw:${conversationId}:${finalStatus}:${session.flowVersion || context.flowVersion || 'v0'}`
    : `raw:session:${userId}:${finalStatus}:${nowIso}`;
  let ledgerForRaw = null;
  if (conversationId && conversationSheetExportRepository.isEnabled()) {
    ledgerForRaw = await conversationSheetExportRepository.findLatestByConversationAndTab(
      conversationId,
      config.googleSheetsTabName,
    );
  }
  const rawAlreadyConfirmed = ledgerForRaw?.rawExportStatus === 'confirmed'
    && ledgerForRaw?.rawExportKey === rawEventKey;
  const rawNeedsRetry = ledgerForRaw?.rawExportStatus === 'failed';
  if (!(rawTab && sheetsEnabled && (!rawAlreadyConfirmed || rawNeedsRetry))) return;
  const rawRow = [
    nowIso,
    finalStatus,
    session.flowId || context.flowId || '',
    session.flowVersion || context.flowVersion || '',
    conversationId || '',
    JSON.stringify(formatted.technicalData),
  ];
  try {
    const rawRes = await googleSheetsService.appendConversationRow(rawRow, {
      tabName: rawTab,
      headers: ['timestamp', 'finalStatus', 'flowId', 'flowVersion', 'conversationId', 'raw'],
    });
    await confirmOrFailRawExport(ledgerForRaw, rawEventKey, conversationId, rawRes, null);
  } catch (rawErr) {
    await confirmOrFailRawExport(ledgerForRaw, rawEventKey, conversationId, null, rawErr);
  }
}
