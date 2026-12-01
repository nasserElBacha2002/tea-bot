/** Etiquetas en español para códigos técnicos del panel de monitoreo. */

const BADGE: Record<string, string> = {
  UP: 'Activo',
  DOWN: 'Inactivo',
  CONNECTED: 'Conectada',
  DB_ISSUE: 'Problema de BD',
  HEALTHY: 'Saludable',
  DEGRADED: 'Degradado',
  CRITICAL: 'Crítico',
  WARNING: 'Advertencia',
  EMERGENCY: 'Emergencia',
  UNKNOWN: 'Desconocido',
  DISABLED: 'Desactivado',
  ENABLED: 'Activado',
  ONLINE: 'En línea',
  OFFLINE: 'Fuera de línea',
  ACTIVE: 'Activa',
  SUSPENDED: 'Suspendida',
  SUCCESS: 'Correcto',
  FAILED: 'Fallido',
  RESOLVED: 'Resuelto',
  OPEN: 'Abierto',
  RUNNING: 'En ejecución',
  BOT_OPERATIONAL: 'Bot operativo',
  PROCESS_UP: 'Proceso activo',
  BACKEND_DEGRADED: 'Backend degradado',
  TWILIO_AND_DB_OK: 'Twilio y BD alineados',
  TWILIO_RECEIVED_NOT_IN_DB: 'Faltan en BD',
  TWILIO_QUERY_FAILED: 'Consulta Twilio fallida',
  NO_ACTIVITY: 'Sin actividad',
  CLEANUP_FAILED: 'Limpieza fallida',
  'N/A': 'No aplica',
};

const DIAGNOSIS_STATUS: Record<string, string> = {
  HEALTHY: 'Todo en orden',
  BACKEND_ISSUE: 'Problema del backend',
  DB_ISSUE: 'Problema de base de datos',
  TWILIO_ACCOUNT_ISSUE: 'Problema de cuenta Twilio',
  TWILIO_SENDER_ISSUE: 'Problema del número WhatsApp',
  PROVIDER_ISSUE: 'Posible problema del proveedor',
  OUTBOUND_DELIVERY_ISSUE: 'Problemas de envío',
  INBOUND_ANOMALY: 'Pocos mensajes entrantes',
  NO_ACTIVITY: 'Sin actividad reciente',
  UNKNOWN: 'Estado incierto',
};

const DIAGNOSIS_SUMMARY_FALLBACK: Record<string, string> = {
  'Signals are within expected bounds': 'Las señales están dentro de lo esperado.',
  'Possible upstream inbound routing issue':
    'Puede haber un problema de enrutamiento de mensajes entrantes en el proveedor.',
  'Bot process is not running': 'El proceso del bot no está en ejecución.',
  'Database is not reachable': 'No se puede conectar a la base de datos.',
  'Twilio account is not active': 'La cuenta de Twilio no está activa.',
  'Twilio balance is at an emergency level': 'El saldo de Twilio está en nivel de emergencia.',
  'WhatsApp sender is not ONLINE': 'El número de WhatsApp no está en línea.',
  'Twilio received messages that are not in the database':
    'Twilio registró mensajes que no están en la base de datos.',
  'Outbound failure rate is high': 'La tasa de fallos de envío es alta.',
  'No recent inbound or outbound against an expected baseline':
    'No hay actividad entrante ni saliente reciente respecto a lo habitual.',
  'Twilio balance is below the configured threshold': 'El saldo de Twilio está por debajo del umbral configurado.',
  'Twilio health check failed': 'Falló la verificación de salud de Twilio.',
  'No published flow is loaded': 'No hay un flujo publicado cargado.',
  'A recent processing error is the latest signal': 'El último evento relevante fue un error de procesamiento.',
  'Inbound is below the expected baseline': 'Los mensajes entrantes están por debajo de lo esperado.',
};

const OPERATIONAL_STATE: Record<string, string> = {
  BOT_OPERATIONAL: 'Bot operativo',
  PROCESS_UP: 'Proceso activo',
  BACKEND_DEGRADED: 'Backend degradado',
  DB_ISSUE: 'Problema de base de datos',
};

const QUALITY_RATING: Record<string, string> = {
  HIGH: 'Alta',
  MEDIUM: 'Media',
  LOW: 'Baja',
  UNKNOWN: 'Desconocida',
};

const PERIOD_LABELS: Record<string, string> = {
  today: 'hoy',
  '7d': 'los últimos 7 días',
  '30d': 'los últimos 30 días',
  custom: 'el período personalizado',
};

export function formatMonitoringBadgeLabel(value: string | null | undefined): string {
  if (!value) return 'Desconocido';
  const trimmed = String(value).trim();
  const upper = trimmed.toUpperCase();
  if (BADGE[upper]) return BADGE[upper];
  if (BADGE[trimmed]) return BADGE[trimmed];
  if (trimmed.includes('pend.')) return trimmed.replace('pend.', 'pendientes');
  return trimmed;
}

export function formatDiagnosisStatus(status: string | null | undefined): string {
  const key = String(status || '').toUpperCase();
  return DIAGNOSIS_STATUS[key] || status || 'Estado';
}

export function formatDiagnosisSummary(summary: string | null | undefined): string {
  const text = String(summary || '').trim();
  if (!text) return 'Sin detalle adicional.';
  return DIAGNOSIS_SUMMARY_FALLBACK[text] || text;
}

export function formatOperationalState(state: string | null | undefined): string {
  const key = String(state || '').toUpperCase();
  return OPERATIONAL_STATE[key] || formatMonitoringBadgeLabel(state);
}

export function formatQualityRating(rating: string | null | undefined): string {
  const key = String(rating || '').toUpperCase();
  return QUALITY_RATING[key] || rating || '—';
}

export function describeOperationalPeriod(period: string | null | undefined): string {
  if (!period) return 'el período seleccionado';
  return PERIOD_LABELS[period] || 'el período seleccionado';
}