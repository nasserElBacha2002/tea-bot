import { Card, CardContent, Grid, Skeleton, Typography } from '@mui/material';
import type { OperationalSummaryResponse } from '../api/monitoringApi';
import { formatMonitoringTime } from '../monitoringDisplay';
import { formatNullableNumber } from '../monitoringDisplay';

function MetricCard({
  label,
  value,
  loading,
  hint,
}: {
  label: string;
  value: string | number | null | undefined;
  loading?: boolean;
  hint?: string;
}) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant="caption" color="text.secondary">{label}</Typography>
        {loading ? <Skeleton width={48} /> : (
          <Typography variant="h6">{value == null ? '—' : value}</Typography>
        )}
        {hint && !loading && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {hint}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

export function MonitoringSummaryGrid({
  cards,
  opsLoading,
}: {
  cards: OperationalSummaryResponse['cards'] | undefined;
  opsLoading: boolean;
}) {
  const loading = opsLoading && !cards;
  const unresolvedHint = cards?.unresolvedSharePercent != null && cards?.episodeOutcomesInPeriod != null
    ? `${cards.unresolvedSharePercent}% de ${cards.episodeOutcomesInPeriod} cierres registrados`
    : 'Abandono o cierre sin información brindada';
  return (
    <Grid container spacing={1.5} sx={{ mb: 2 }}>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}><MetricCard label="Mensajes recibidos" value={cards?.messagesReceived} loading={loading} /></Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}><MetricCard label="Enviados (WhatsApp)" value={cards?.messagesSent} loading={loading} /></Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}><MetricCard label="Conversaciones activas" value={cards?.activeConversations} loading={loading} /></Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}>
        <MetricCard
          label="Terminaron sin resultado"
          value={formatNullableNumber(cards?.unresolvedInPeriod ?? null)}
          hint={unresolvedHint}
          loading={loading}
        />
      </Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}>
        <MetricCard
          label="Devoluciones al bot"
          value={formatNullableNumber(cards?.humanReturnsInPeriod ?? null)}
          loading={loading}
        />
      </Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}><MetricCard label="Derivaciones pendientes" value={formatNullableNumber(cards?.pendingHandoffs ?? null)} loading={loading} /></Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}><MetricCard label="Envíos fallidos" value={formatNullableNumber(cards?.deliveryFailedInPeriod ?? null)} loading={loading} /></Grid>
      <Grid size={{ xs: 6, sm: 4, md: 2 }}><MetricCard label="Última actividad del bot" value={cards?.lastBotActivityAt ? formatMonitoringTime(cards.lastBotActivityAt) : '—'} loading={loading} /></Grid>
    </Grid>
  );
}
