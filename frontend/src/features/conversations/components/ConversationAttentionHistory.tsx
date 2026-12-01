import React from 'react';
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Typography,
  Stack,
  CircularProgress,
  Alert,
  Chip,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useConversationAttentionTransitions } from '../hooks/useConversationAttentionTransitions';
import {
  attentionTransitionOutcomeLabel,
  attentionTransitionReasonLabel,
  attentionTransitionTypeLabel,
} from '../utils/attentionTransitionLabels';
import { formatShortDateTime } from '../utils/conversationDisplay';

interface Props {
  conversationId: string;
}

export const ConversationAttentionHistory: React.FC<Props> = ({ conversationId }) => {
  const { data, isLoading, error } = useConversationAttentionTransitions(conversationId);
  const items = data?.items ?? [];

  return (
    <Accordion
      disableGutters
      elevation={0}
      sx={{
        '&:before': { display: 'none' },
        borderTop: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.default',
      }}
      data-testid="conversation-attention-history"
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 40, px: 1.5 }}>
        <Typography variant="caption" fontWeight={600}>
          Historial de atención ({items.length})
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0, px: 1.5, pb: 1 }}>
        {isLoading && (
          <Stack direction="row" spacing={1} alignItems="center">
            <CircularProgress size={16} />
            <Typography variant="caption">Cargando transiciones…</Typography>
          </Stack>
        )}
        {error && (
          <Alert severity="warning" sx={{ py: 0 }}>
            No se pudo cargar el historial de atención.
          </Alert>
        )}
        {!isLoading && !error && items.length === 0 && (
          <Typography variant="caption" color="text.secondary">
            Sin transiciones registradas aún (solo desde el deploy con DIN-446).
          </Typography>
        )}
        {!isLoading && items.length > 0 && (
          <Stack spacing={0.75}>
            {items.map((row) => (
              <Stack
                key={row.id}
                spacing={0.25}
                sx={{
                  py: 0.5,
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                  '&:last-child': { borderBottom: 'none' },
                }}
              >
                <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap">
                  <Typography variant="caption" fontWeight={600}>
                    {attentionTransitionTypeLabel(row.transitionType)}
                  </Typography>
                  <Chip
                    size="small"
                    label={attentionTransitionOutcomeLabel(row.outcome)}
                    variant="outlined"
                    sx={{ height: 20, '& .MuiChip-label': { px: 0.75, fontSize: '0.65rem' } }}
                  />
                  {row.reentryArmed === true && (
                    <Chip
                      size="small"
                      label="Reentrada armada"
                      color="info"
                      variant="outlined"
                      sx={{ height: 20, '& .MuiChip-label': { px: 0.75, fontSize: '0.65rem' } }}
                    />
                  )}
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  {formatShortDateTime(row.createdAt) || '—'}
                  {row.previousStatus || row.newStatus
                    ? ` · ${row.previousStatus ?? '?'} → ${row.newStatus ?? '?'}`
                    : ''}
                  {row.reasonCode
                    ? ` · ${attentionTransitionReasonLabel(row.reasonCode)}`
                    : ''}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </AccordionDetails>
    </Accordion>
  );
};