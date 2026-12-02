import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  fetchBillingDashboard,
  fetchConversationsMetrics,
  fetchDailyMetrics,
  fetchHandoffsMetrics,
  fetchMonitoringOverview,
  fetchOperationalSummary,
  fetchSheetSyncMetrics,
  type BillingDashboardResponse,
  type BillingPeriod,
  type ConversationsMetricsResponse,
  type DailyMetricsResponse,
  type HandoffsMetricsResponse,
  type MonitoringOverview,
  type MonitoringPeriodQuery,
  type OperationalSummaryResponse,
  type SheetSyncMetricsResponse,
} from './api/monitoringApi';

export function isCanceledMonitoringRequest(error: unknown) {
  return axios.isCancel(error) || (error instanceof Error && error.name === 'CanceledError');
}

type OverviewLoadInput = {
  signal: AbortSignal;
  isCurrent: () => boolean;
  setOverviewLoading: (value: boolean) => void;
  setData: (value: MonitoringOverview) => void;
  setOverviewError: (value: string | null) => void;
};

export async function runOverviewLoad(input: OverviewLoadInput) {
  input.setOverviewLoading(true);
  try {
    const overview = await fetchMonitoringOverview(input.signal);
    if (!input.isCurrent()) return;
    input.setData(overview);
    input.setOverviewError(null);
  } catch (error) {
    if (isCanceledMonitoringRequest(error) || !input.isCurrent()) return;
    input.setOverviewError('No se pudo cargar el resumen de salud del backend.');
  } finally {
    if (input.isCurrent()) input.setOverviewLoading(false);
  }
}

type OperationalLoadInput = {
  signal: AbortSignal;
  periodQuery: MonitoringPeriodQuery;
  isCurrent: () => boolean;
  setOpsLoading: (value: boolean) => void;
  setSummary: (value: OperationalSummaryResponse) => void;
  setDaily: (value: DailyMetricsResponse) => void;
  setHandoffs: (value: HandoffsMetricsResponse) => void;
  setConversations: (value: ConversationsMetricsResponse) => void;
  setSheets: (value: SheetSyncMetricsResponse) => void;
  setSheetsError: (value: string | null) => void;
  setOpsError: (value: string | null) => void;
  setLastRefreshAt: (value: string) => void;
};

export async function runOperationalLoad(input: OperationalLoadInput) {
  input.setOpsLoading(true);
  const results = await Promise.allSettled([
    fetchOperationalSummary(input.periodQuery, input.signal),
    fetchDailyMetrics(input.periodQuery, input.signal),
    fetchHandoffsMetrics(input.periodQuery, input.signal),
    fetchConversationsMetrics(input.periodQuery, input.signal),
    fetchSheetSyncMetrics(input.signal),
  ]);
  if (!input.isCurrent()) return;
  const errors: string[] = [];
  const apply = <T,>(idx: number, setter: (value: T) => void, label: string) => {
    const result = results[idx];
    if (result.status === 'fulfilled') setter(result.value as T);
    else if (!isCanceledMonitoringRequest(result.reason)) errors.push(label);
  };
  apply(0, input.setSummary, 'resumen');
  apply(1, input.setDaily, 'métricas diarias');
  apply(2, input.setHandoffs, 'derivaciones');
  apply(3, input.setConversations, 'conversaciones');
  if (results[4].status === 'fulfilled') {
    input.setSheets(results[4].value);
    input.setSheetsError(null);
  } else if (!isCanceledMonitoringRequest(results[4].reason)) {
    input.setSheetsError('Integración Google Sheets no disponible.');
  }
  input.setOpsError(errors.length ? `Falló: ${errors.join(', ')}.` : null);
  input.setOpsLoading(false);
  input.setLastRefreshAt(new Date().toISOString());
}

type BillingLoadInput = {
  signal: AbortSignal;
  billingPeriod: BillingPeriod;
  billingCustomStart: string;
  billingCustomEnd: string;
  isCurrent: () => boolean;
  setBilling: (value: BillingDashboardResponse | null) => void;
  setBillingLoading: (value: boolean) => void;
  setBillingError: (value: string | null) => void;
  setLastBillingRefreshAt: (value: string) => void;
};

export async function runBillingLoad(input: BillingLoadInput) {
  input.setBillingLoading(true);
  try {
    const billingMetrics = await fetchBillingDashboard(
      input.billingPeriod,
      input.signal,
      input.billingPeriod === 'custom'
        ? { startDay: input.billingCustomStart, endDay: input.billingCustomEnd }
        : undefined,
    );
    if (!input.isCurrent()) return;
    input.setBilling(billingMetrics);
    input.setBillingError(null);
    input.setLastBillingRefreshAt(new Date().toISOString());
  } catch (error) {
    if (isCanceledMonitoringRequest(error) || !input.isCurrent()) return;
    if (error instanceof Error && error.message === 'custom_period_incomplete') return;
    input.setBillingError('No se pudo cargar el panel económico.');
  } finally {
    if (input.isCurrent()) input.setBillingLoading(false);
  }
}

export function useMonitoringOverview() {
  const [data, setData] = useState<MonitoringOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const overviewAbortRef = useRef<AbortController | null>(null);
  const overviewVersion = useRef(0);
  const overviewPollRef = useRef<number | null>(null);

  const loadOverview = useCallback(async () => {
    overviewAbortRef.current?.abort();
    const controller = new AbortController();
    overviewAbortRef.current = controller;
    const version = overviewVersion.current + 1;
    overviewVersion.current = version;
    await runOverviewLoad({
      signal: controller.signal,
      isCurrent: () => version === overviewVersion.current,
      setOverviewLoading,
      setData,
      setOverviewError,
    });
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (overviewPollRef.current != null) window.clearInterval(overviewPollRef.current);
    overviewPollRef.current = window.setInterval(() => {
      void loadOverview();
    }, 60_000);
    return () => {
      overviewAbortRef.current?.abort();
      if (overviewPollRef.current != null) window.clearInterval(overviewPollRef.current);
    };
  }, [loadOverview]);

  useEffect(() => () => {
    overviewAbortRef.current?.abort();
  }, []);

  return { data, overviewLoading, overviewError, loadOverview };
}

export function useMonitoringOperational(periodQuery: MonitoringPeriodQuery) {
  const [summary, setSummary] = useState<OperationalSummaryResponse | null>(null);
  const [daily, setDaily] = useState<DailyMetricsResponse | null>(null);
  const [handoffs, setHandoffs] = useState<HandoffsMetricsResponse | null>(null);
  const [conversations, setConversations] = useState<ConversationsMetricsResponse | null>(null);
  const [sheets, setSheets] = useState<SheetSyncMetricsResponse | null>(null);
  const [opsLoading, setOpsLoading] = useState(false);
  const [opsError, setOpsError] = useState<string | null>(null);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [lastRefreshAt, setLastRefreshAt] = useState<string | null>(null);
  const opsAbortRef = useRef<AbortController | null>(null);
  const opsVersion = useRef(0);
  const opsPollRef = useRef<number | null>(null);

  const loadOperational = useCallback(async () => {
    opsAbortRef.current?.abort();
    const controller = new AbortController();
    opsAbortRef.current = controller;
    const version = opsVersion.current + 1;
    opsVersion.current = version;
    await runOperationalLoad({
      signal: controller.signal,
      periodQuery,
      isCurrent: () => version === opsVersion.current,
      setOpsLoading,
      setSummary,
      setDaily,
      setHandoffs,
      setConversations,
      setSheets,
      setSheetsError,
      setOpsError,
      setLastRefreshAt,
    });
  }, [periodQuery]);

  useEffect(() => {
    void loadOperational();
  }, [loadOperational]);

  useEffect(() => {
    if (opsPollRef.current != null) window.clearInterval(opsPollRef.current);
    opsPollRef.current = window.setInterval(() => {
      void loadOperational();
    }, 60_000);
    return () => {
      if (opsPollRef.current != null) window.clearInterval(opsPollRef.current);
    };
  }, [loadOperational]);

  useEffect(() => () => {
    opsAbortRef.current?.abort();
  }, []);

  return {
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
  };
}

export function useMonitoringBilling(billingPeriod: BillingPeriod, billingCustomStart: string, billingCustomEnd: string) {
  const [billing, setBilling] = useState<BillingDashboardResponse | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [lastBillingRefreshAt, setLastBillingRefreshAt] = useState<string | null>(null);
  const billingAbortRef = useRef<AbortController | null>(null);
  const billingVersion = useRef(0);
  const billingPollRef = useRef<number | null>(null);
  const billingCustomReady = useMemo(
    () => billingPeriod !== 'custom' || (Boolean(billingCustomStart) && Boolean(billingCustomEnd)),
    [billingPeriod, billingCustomStart, billingCustomEnd],
  );
  const billingPeriodKey = useMemo(
    () => (billingPeriod === 'custom' ? `custom:${billingCustomStart}:${billingCustomEnd}` : billingPeriod),
    [billingPeriod, billingCustomStart, billingCustomEnd],
  );

  const loadBilling = useCallback(async () => {
    if (!billingCustomReady) {
      billingAbortRef.current?.abort();
      setBilling(null);
      setBillingLoading(false);
      return;
    }
    billingAbortRef.current?.abort();
    const controller = new AbortController();
    billingAbortRef.current = controller;
    const version = billingVersion.current + 1;
    billingVersion.current = version;
    await runBillingLoad({
      signal: controller.signal,
      billingPeriod,
      billingCustomStart,
      billingCustomEnd,
      isCurrent: () => version === billingVersion.current,
      setBilling,
      setBillingLoading,
      setBillingError,
      setLastBillingRefreshAt,
    });
  }, [billingPeriod, billingCustomEnd, billingCustomStart, billingCustomReady]);

  const clearBilling = useCallback(() => {
    setBilling(null);
  }, []);

  useEffect(() => {
    if (!billingCustomReady) return undefined;
    if (billingPollRef.current != null) window.clearInterval(billingPollRef.current);
    billingPollRef.current = window.setInterval(() => {
      void loadBilling();
    }, 60_000);
    return () => {
      if (billingPollRef.current != null) window.clearInterval(billingPollRef.current);
    };
  }, [loadBilling, billingCustomReady]);

  useEffect(() => () => {
    billingAbortRef.current?.abort();
  }, []);

  return {
    billing,
    billingLoading,
    billingError,
    lastBillingRefreshAt,
    loadBilling,
    setBillingError,
    clearBilling,
    billingPeriodKey,
  };
}
