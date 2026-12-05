import { noteRetentionSignal } from '../../monitoring/job-status.store.js';

const ROW_LEVEL_EVENTS = new Set(['sql_deleted', 'runtime_cleaned', 'runtime_cleanup_failed', 'runtime_cleanup_skipped']);

export function logRetention(event, payload = {}) {
  const quietRows = process.env.TB_QUIET_RETENTION_ROW_LOGS === '1';
  if (!(quietRows && ROW_LEVEL_EVENTS.has(event))) {
    console.log(JSON.stringify({
      event,
      job: 'conversation_retention',
      ...payload,
    }));
  }
  try {
    noteRetentionSignal(event, payload);
  } catch (error) {
    // Retention telemetry is supplementary to the sweep itself.
    console.error(`[Monitoring] retention signal failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
