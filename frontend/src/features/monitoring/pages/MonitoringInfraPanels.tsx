import { Box, Paper, Typography } from '@mui/material';
import type { MonitoringOverview, SheetSyncMetricsResponse } from '../api/monitoringApi';
import { formatMonitoringTime } from '../monitoringDisplay';
import { formatDiagnosisSummary, formatQualityRating } from '../monitoringLabels';
import { MonitoringBadge, MonitoringRow, MonitoringSection } from './monitoringLayout';

export function MonitoringConnectedServices({
  data,
  sheets,
}: {
  data: MonitoringOverview;
  sheets: SheetSyncMetricsResponse | null;
}) {
  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Typography variant="overline">Servicios conectados</Typography>
      <MonitoringRow label="Servidor del bot"><MonitoringBadge value={data.bot.process.up ? 'UP' : 'DOWN'} /></MonitoringRow>
      <MonitoringRow label="Base de datos"><MonitoringBadge value={data.bot.database.ok ? 'CONNECTED' : 'DB_ISSUE'} /></MonitoringRow>
      <MonitoringRow label="Estado del bot"><MonitoringBadge value={data.bot.operationalState} /></MonitoringRow>
      <MonitoringRow label="Chequeos programados de Twilio"><MonitoringBadge value={data.monitoringEnabled ? (data.twilio.status || 'UNKNOWN') : 'DISABLED'} /></MonitoringRow>
      <MonitoringRow label="Trabajos de Google Sheets"><MonitoringBadge value={sheets?.sheetSync?.available === false ? 'N/A' : `${sheets?.sheetSync?.pending ?? '—'} pend.`} /></MonitoringRow>
      <MonitoringRow label="Última sincronización correcta"><Typography variant="body2">{formatMonitoringTime(sheets?.sheetSync?.lastSuccessAt ?? null)}</Typography></MonitoringRow>
      <MonitoringRow label="Limpieza de datos antigua"><MonitoringBadge value={data.jobs.conversationRetention.enabled ? 'ENABLED' : 'DISABLED'} /></MonitoringRow>
      <MonitoringRow label="Última limpieza"><Typography variant="body2">{formatMonitoringTime(data.jobs.conversationRetention.lastRun)}</Typography></MonitoringRow>
    </Paper>
  );
}

export function MonitoringPlatformSections({
  data,
  sheets,
}: {
  data: MonitoringOverview;
  sheets: SheetSyncMetricsResponse | null;
}) {
  return (
    <>
      <MonitoringSection title="Estado del bot">
        <MonitoringRow label="Proceso"><MonitoringBadge value={data.bot.process.up ? 'UP' : 'DOWN'} /></MonitoringRow>
        <MonitoringRow label="Modo operativo"><MonitoringBadge value={data.bot.operationalState} /></MonitoringRow>
        <MonitoringRow label="Base de datos"><MonitoringBadge value={data.bot.database.ok ? 'CONNECTED' : 'DB_ISSUE'} /></MonitoringRow>
        <MonitoringRow label="Flujos publicados"><Typography variant="body2">{data.bot.flowsLoaded ? 'Cargados' : 'Sin flujo publicado'}</Typography></MonitoringRow>
        <MonitoringRow label="Último mensaje procesado"><Typography variant="body2">{formatMonitoringTime(data.bot.activity.lastProcessedAt)}</Typography></MonitoringRow>
      </MonitoringSection>
      <MonitoringSection title="Cuenta Twilio">
        <MonitoringRow label="Estado de cuenta"><MonitoringBadge value={data.twilio.accountStatus || data.twilio.status} /></MonitoringRow>
        <MonitoringRow label="Saldo"><Typography variant="body2">{data.balance.balance == null ? '—' : `USD ${data.balance.balance.toFixed(2)}`}</Typography></MonitoringRow>
        <MonitoringRow label="Nivel de saldo"><MonitoringBadge value={data.balance.severity} /></MonitoringRow>
        <MonitoringRow label="Días estimados restantes"><Typography variant="body2">{data.balance.estimatedDaysRemaining ?? '—'}</Typography></MonitoringRow>
      </MonitoringSection>
      <MonitoringAccountSections data={data} sheets={sheets} />
    </>
  );
}

function MonitoringAccountSections({
  data,
  sheets,
}: {
  data: MonitoringOverview;
  sheets: SheetSyncMetricsResponse | null;
}) {
  const activity = data.activity;
  return (
    <>
      <MonitoringSection title="Número WhatsApp">
        <MonitoringRow label="Estado del emisor"><MonitoringBadge value={data.twilio.senderStatus || 'UNKNOWN'} /></MonitoringRow>
        <MonitoringRow label="Calidad"><Typography variant="body2">{formatQualityRating(data.twilio.qualityRating)}</Typography></MonitoringRow>
        <MonitoringRow label="Última verificación"><Typography variant="body2">{formatMonitoringTime(data.twilio.checkedAt)}</Typography></MonitoringRow>
      </MonitoringSection>
      <MonitoringSection title="Base de datos">
        <MonitoringRow label="Conexión"><MonitoringBadge value={data.bot.database.ok ? 'CONNECTED' : 'DB_ISSUE'} /></MonitoringRow>
        <MonitoringRow label="Latencia"><Typography variant="body2">{data.bot.database.latencyMs == null ? '—' : `${data.bot.database.latencyMs} ms`}</Typography></MonitoringRow>
      </MonitoringSection>
      <MonitoringSection title="Últimos eventos">
        <MonitoringRow label="Último entrante"><Typography variant="body2">{formatMonitoringTime(data.bot.activity.lastInboundAt)}</Typography></MonitoringRow>
        <MonitoringRow label="Último saliente"><Typography variant="body2">{formatMonitoringTime(data.bot.activity.lastOutboundAt)}</Typography></MonitoringRow>
        <MonitoringRow label="Último flujo exitoso"><Typography variant="body2">{formatMonitoringTime(data.bot.activity.lastSuccessfulFlowAt)}</Typography></MonitoringRow>
        <MonitoringRow label="Último error"><Typography variant="body2">{formatMonitoringTime(data.bot.activity.lastErrorAt)}</Typography></MonitoringRow>
      </MonitoringSection>
      <MonitoringTrafficSections activity={activity} data={data} sheets={sheets} />
    </>
  );
}

function MonitoringRecentTraffic({ activity }: { activity: MonitoringOverview['activity'] }) {
  const last60 = activity?.last60m;
  return (
    <MonitoringSection title="Tráfico reciente">
      <Typography variant="caption" color="text.secondary">Últimos 60 minutos</Typography>
      <MonitoringRow label="Entrantes"><Typography variant="body2">{last60?.inbound ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="Salientes"><Typography variant="body2">{last60?.outbound ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="Fallidos"><Typography variant="body2">{last60?.failed ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="Procesados"><Typography variant="body2">{last60?.processed ?? '—'}</Typography></MonitoringRow>
      <Typography variant="caption" color="text.secondary">Entrantes en 15 min / 24 h</Typography>
      <MonitoringRow label="15 minutos"><Typography variant="body2">{activity?.last15m?.inbound ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="24 horas"><Typography variant="body2">{activity?.last24h?.inbound ?? '—'}</Typography></MonitoringRow>
    </MonitoringSection>
  );
}

function MonitoringDelivery({ activity }: { activity: MonitoringOverview['activity'] }) {
  const last60 = activity?.last60m;
  const delivery = activity?.delivery;
  return (
    <MonitoringSection title="Entrega de mensajes">
      <MonitoringRow label="Entregados"><Typography variant="body2">{last60?.delivered ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="Leídos"><Typography variant="body2">{last60?.read ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="Tasa de entrega"><Typography variant="body2">{delivery?.deliveryRate == null ? '—' : `${delivery.deliveryRate}%`}</Typography></MonitoringRow>
      <MonitoringRow label="Tasa de fallo"><Typography variant="body2">{delivery?.failureRate == null ? '—' : `${delivery.failureRate}%`}</Typography></MonitoringRow>
      <MonitoringRow label="Errores frecuentes"><Typography variant="body2">{delivery?.topErrorCodes?.map((item) => `${item.code} (${item.count})`).join(', ') || '—'}</Typography></MonitoringRow>
    </MonitoringSection>
  );
}

function MonitoringTrafficSections({
  data,
  sheets,
  activity,
}: {
  data: MonitoringOverview;
  sheets: SheetSyncMetricsResponse | null;
  activity: MonitoringOverview['activity'];
}) {
  return (
    <>
      <MonitoringRecentTraffic activity={activity} />
      <MonitoringDelivery activity={activity} />
      <MonitoringJobsSection data={data} sheets={sheets} />
    </>
  );
}

function MonitoringJobsSection({
  data,
  sheets,
}: {
  data: MonitoringOverview;
  sheets: SheetSyncMetricsResponse | null;
}) {
  return (
    <>
      <MonitoringSection title="Tareas en segundo plano">
        <MonitoringRow label="Retención de datos"><MonitoringBadge value={data.jobs.conversationRetention.enabled ? 'ENABLED' : 'DISABLED'} /></MonitoringRow>
        <MonitoringRow label="Último resultado"><MonitoringBadge value={data.jobs.conversationRetention.lastStatus || 'UNKNOWN'} /></MonitoringRow>
        <MonitoringRow label="Última ejecución"><Typography variant="body2">{formatMonitoringTime(data.jobs.conversationRetention.lastRun)}</Typography></MonitoringRow>
        <MonitoringRow label="Registros eliminados"><Typography variant="body2">{data.jobs.conversationRetention.lastDeleted ?? '—'}</Typography></MonitoringRow>
        <MonitoringRow label="Conciliación Twilio ↔ BD"><MonitoringBadge value={data.reconciliation.status} /></MonitoringRow>
        <MonitoringRow label="Exportaciones a Sheets fallidas"><Typography variant="body2">{sheets?.sheetSync?.failed ?? '—'}</Typography></MonitoringRow>
      </MonitoringSection>
      <MonitoringSection title="Incidentes recientes">
        {data.incidents.length === 0 && <Typography variant="body2">No hay incidentes registrados.</Typography>}
        {data.incidents.slice(0, 8).map((incident) => (
          <Box key={incident.id} sx={{ py: 0.75 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <MonitoringBadge value={incident.status} />
              <Typography variant="body2">{formatDiagnosisSummary(incident.summary)}</Typography>
            </Box>
            <Typography variant="caption" color="text.secondary">{formatMonitoringTime(incident.startedAt)}</Typography>
          </Box>
        ))}
      </MonitoringSection>
    </>
  );
}
