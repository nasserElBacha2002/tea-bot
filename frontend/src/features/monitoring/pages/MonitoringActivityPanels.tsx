import { Box, Paper, Typography } from '@mui/material';
import type {
  ConversationsMetricsResponse,
  DailyMetricsResponse,
  HandoffsMetricsResponse,
  OperationalSummaryResponse,
} from '../api/monitoringApi';
import { DailyBarChart } from '../components/DailyBarChart';
import { formatNullableNumber } from '../monitoringDisplay';
import { MonitoringRow } from './monitoringLayout';

function HistoricalActivity({
  cards,
  daily,
  conversations,
}: {
  cards: OperationalSummaryResponse['cards'] | undefined;
  daily: DailyMetricsResponse | null;
  conversations: ConversationsMetricsResponse | null;
}) {
  const messagePoints = (daily?.daily ?? []).map((row) => ({
    label: row.dayAr,
    inbound: row.inbound,
    outbound: row.whatsappOutbound,
  }));
  const conversationPoints = (conversations?.dailyNew ?? []).map((row) => ({
    label: row.dayAr,
    value: row.newConversations,
  }));
  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Typography variant="overline">Actividad histórica</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mt: 1 }}>
        <Box sx={{ flex: '1 1 320px' }}>
          <DailyBarChart title="Mensajes diarios (entrante / saliente WA)" points={messagePoints} showDual />
        </Box>
        <Box sx={{ flex: '1 1 240px' }}>
          <DailyBarChart title="Conversaciones nuevas por día" points={conversationPoints} />
        </Box>
      </Box>
      <MonitoringRow label="Respuestas del bot (período)"><Typography variant="body2">{cards?.messagesAutomatic ?? '—'}</Typography></MonitoringRow>
      <MonitoringRow label="Respuestas de agentes (período)"><Typography variant="body2">{cards?.messagesManual ?? '—'}</Typography></MonitoringRow>
    </Paper>
  );
}

function ClosureOutcomes({ summary }: { summary: OperationalSummaryResponse | null }) {
  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Typography variant="overline">Cómo terminaron las conversaciones</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
        Un cierre por conversación: última exportación exitosa en el período (sin contar reintentos fallidos).
      </Typography>
      <MonitoringRow label="Sin resultado (abandono u otros)">
        <Typography variant="body2">{formatNullableNumber(summary?.cards?.unresolvedInPeriod ?? null)}</Typography>
      </MonitoringRow>
      <MonitoringRow label="Resueltas por el bot">
        <Typography variant="body2">{formatNullableNumber(summary?.closure?.period?.resolvedInPeriod ?? null)}</Typography>
      </MonitoringRow>
      <MonitoringRow label="Derivadas a un humano">
        <Typography variant="body2">{formatNullableNumber(summary?.closure?.period?.escalatedInPeriod ?? null)}</Typography>
      </MonitoringRow>
      <MonitoringRow label="Total de cierres registrados">
        <Typography variant="body2">{formatNullableNumber(summary?.closure?.period?.episodesInPeriod ?? null)}</Typography>
      </MonitoringRow>
      <MonitoringRow label="Porcentaje sin resultado">
        <Typography variant="body2">
          {summary?.cards?.unresolvedSharePercent != null ? `${summary.cards.unresolvedSharePercent}%` : '—'}
        </Typography>
      </MonitoringRow>
    </Paper>
  );
}

function HumanAttention({ handoffs }: { handoffs: HandoffsMetricsResponse | null }) {
  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Typography variant="overline">Atención humana</Typography>
      <MonitoringRow label="Esperando agente"><Typography variant="body2">{formatNullableNumber(handoffs?.current?.pending ?? null)}</Typography></MonitoringRow>
      <MonitoringRow label="Con agente asignado"><Typography variant="body2">{formatNullableNumber(handoffs?.current?.assigned ?? null)}</Typography></MonitoringRow>
      <MonitoringRow label="Casos cerrados por agente"><Typography variant="body2">{formatNullableNumber(handoffs?.current?.resolved ?? null)}</Typography></MonitoringRow>
      <MonitoringRow label="Espera más antigua (minutos)"><Typography variant="body2">{formatNullableNumber(handoffs?.current?.oldestPendingAgeMinutes ?? null)}</Typography></MonitoringRow>
      <MonitoringRow label="Promedio hasta asignar (min)"><Typography variant="body2">{formatNullableNumber(handoffs?.period?.avgMinutesToAssign ?? null)}</Typography></MonitoringRow>
      <MonitoringRow label="Promedio hasta resolver (min)"><Typography variant="body2">{formatNullableNumber(handoffs?.period?.avgMinutesToResolve ?? null)}</Typography></MonitoringRow>
    </Paper>
  );
}

export function MonitoringActivityPanels({
  summary,
  daily,
  conversations,
  handoffs,
}: {
  summary: OperationalSummaryResponse | null;
  daily: DailyMetricsResponse | null;
  conversations: ConversationsMetricsResponse | null;
  handoffs: HandoffsMetricsResponse | null;
}) {
  return (
    <>
      <HistoricalActivity cards={summary?.cards} daily={daily} conversations={conversations} />
      <ClosureOutcomes summary={summary} />
      <HumanAttention handoffs={handoffs} />
    </>
  );
}
