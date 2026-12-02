import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Typography,
  Button,
  ToggleButton,
  ToggleButtonGroup,
  TextField,
  Skeleton,
} from '@mui/material';
import {
  downloadBillingDashboardCsv,
  type BillingPeriod,
  type MonitoringPeriodQuery,
} from '../api/monitoringApi';
import { formatMonitoringTime } from '../monitoringDisplay';
import {
  describeOperationalPeriod,
  formatDiagnosisStatus,
  formatDiagnosisSummary,
} from '../monitoringLabels';
import { BillingCostsPanel } from '../components/BillingCostsPanel';
import { MonitoringActivityPanels } from './MonitoringActivityPanels';
import { MonitoringConnectedServices, MonitoringPlatformSections } from './MonitoringInfraPanels';
import { MonitoringSummaryGrid } from './MonitoringSummaryGrid';
import {
  useMonitoringBilling,
  useMonitoringOperational,
  useMonitoringOverview,
} from '../useMonitoringLoads';

type PeriodKey = MonitoringPeriodQuery['period'];

export const MonitoringPage: React.FC = () => {
  const [period, setPeriod] = useState<PeriodKey>('7d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>('7d');
  const [billingCustomStart, setBillingCustomStart] = useState('');
  const [billingCustomEnd, setBillingCustomEnd] = useState('');
  const [csvExporting, setCsvExporting] = useState(false);

  const periodQuery = useMemo<MonitoringPeriodQuery>(() => (
    period === 'custom' && customStart && customEnd
      ? { period: 'custom', startDay: customStart, endDay: customEnd }
      : { period: period || '7d' }
  ), [period, customStart, customEnd]);

  const { data, overviewLoading, overviewError, loadOverview } = useMonitoringOverview();
  const {
    summary,
    daily,
    handoffs,
    conversations,
    sheets,
    opsLoading,
    opsError,
    sheetsError,
    lastRefreshAt,
    loadOperational,
  } = useMonitoringOperational(periodQuery);
  const {
    billing,
    billingLoading,
    billingError,
    lastBillingRefreshAt,
    loadBilling,
    setBillingError,
    clearBilling,
    billingPeriodKey,
  } = useMonitoringBilling(billingPeriod, billingCustomStart, billingCustomEnd);

  useEffect(() => {
    clearBilling();
  }, [billingPeriodKey, clearBilling]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const refreshAll = useCallback(() => {
    void loadOverview();
    void loadOperational();
    void loadBilling();
  }, [loadOverview, loadOperational, loadBilling]);

  const handleCsvExport = async () => {
    setCsvExporting(true);
    try {
      await downloadBillingDashboardCsv(
        billingPeriod,
        billingPeriod === 'custom' ? { startDay: billingCustomStart, endDay: billingCustomEnd } : undefined,
      );
    } catch {
      setBillingError('No se pudo exportar el CSV autenticado.');
    } finally {
      setCsvExporting(false);
    }
  };

  const cards = summary?.cards;

  return (
    <Box sx={{ overflow: 'auto', p: { xs: 1.5, sm: 2 }, height: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h6" sx={{ flex: 1 }}>Monitoreo</Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={period}
          onChange={(_, value) => value && setPeriod(value as PeriodKey)}
        >
          <ToggleButton value="today">Hoy</ToggleButton>
          <ToggleButton value="7d">7 días</ToggleButton>
          <ToggleButton value="30d">30 días</ToggleButton>
          <ToggleButton value="custom">Personalizado</ToggleButton>
        </ToggleButtonGroup>
        {period === 'custom' && (
          <>
            <TextField size="small" label="Desde" type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField size="small" label="Hasta" type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} InputLabelProps={{ shrink: true }} />
          </>
        )}
        <Button size="small" variant="outlined" onClick={refreshAll} disabled={overviewLoading || opsLoading || billingLoading}>
          Actualizar
        </Button>
      </Box>
      {lastRefreshAt && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Última actualización operativa: {formatMonitoringTime(lastRefreshAt)}
        </Typography>
      )}
      {overviewError && <Alert severity="error" sx={{ mb: 2 }}>{overviewError}</Alert>}
      {opsError && <Alert severity="warning" sx={{ mb: 2 }}>{opsError}</Alert>}
      {sheetsError && <Alert severity="info" sx={{ mb: 2 }}>{sheetsError}</Alert>}
      {data && (
        <Alert severity={data.diagnosis.severity === 'HEALTHY' ? 'success' : data.diagnosis.severity === 'CRITICAL' ? 'error' : 'warning'} sx={{ mb: 2 }}>
          <strong>{formatDiagnosisStatus(data.diagnosis.status)}</strong>
          {' — '}
          {formatDiagnosisSummary(data.diagnosis.summary)}
        </Alert>
      )}

      <Typography variant="overline" sx={{ display: 'block', mb: 0.5 }}>Resumen operativo</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
        Mensajes y conversaciones de {describeOperationalPeriod(period ?? '7d')}. Los costos usan el filtro de la sección inferior.
      </Typography>
      <MonitoringSummaryGrid cards={cards} opsLoading={opsLoading} />

      {lastBillingRefreshAt && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Última actualización económica: {formatMonitoringTime(lastBillingRefreshAt)}
        </Typography>
      )}
      {billingError && <Alert severity="error" sx={{ mb: 2 }}>{billingError}</Alert>}
      <BillingCostsPanel
        period={billingPeriod}
        onPeriodChange={setBillingPeriod}
        customStart={billingCustomStart}
        customEnd={billingCustomEnd}
        onCustomStartChange={setBillingCustomStart}
        onCustomEndChange={setBillingCustomEnd}
        data={billing}
        loading={billingLoading}
        onExportCsv={() => { void handleCsvExport(); }}
        exportDisabled={csvExporting}
      />

      {data && (
        <>
          <MonitoringActivityPanels
            summary={summary}
            daily={daily}
            conversations={conversations}
            handoffs={handoffs}
          />
          <MonitoringConnectedServices data={data} sheets={sheets} />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
            <MonitoringPlatformSections data={data} sheets={sheets} />
          </Box>
          {!data.monitoringEnabled && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
              El monitoreo programado de Twilio está desactivado (MONITORING_ENABLED). Las métricas desde la base de datos siguen visibles; alertas y consultas periódicas a Twilio no se ejecutan.
            </Typography>
          )}
        </>
      )}
      {!data && overviewLoading && <Skeleton height={120} />}
    </Box>
  );
};
