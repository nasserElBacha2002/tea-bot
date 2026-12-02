import React from 'react';
import { Box, Chip, Paper, Typography } from '@mui/material';
import { monitoringBadgeColor } from '../monitoringDisplay';
import { formatMonitoringBadgeLabel } from '../monitoringLabels';

export function MonitoringBadge({ value }: { value: string | null | undefined }) {
  const raw = value || 'UNKNOWN';
  const label = formatMonitoringBadgeLabel(raw);
  return <Chip size="small" label={label} color={monitoringBadgeColor(raw)} />;
}

export function MonitoringRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.5 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Box sx={{ textAlign: 'right' }}>{children}</Box>
    </Box>
  );
}

export function MonitoringSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Paper sx={{ p: 2, minWidth: 260, flex: '1 1 280px' }}>
      <Typography variant="overline">{title}</Typography>
      {children}
    </Paper>
  );
}
