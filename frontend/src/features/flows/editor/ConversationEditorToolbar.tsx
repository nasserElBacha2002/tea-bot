import { Box, Button, Chip, IconButton, Toolbar, Typography } from '@mui/material';
import { ArrowBack, Build, CloudUpload, Download, PlayArrow, Save } from '@mui/icons-material';
import type { SaveFlowPhase } from './model/conversationSaveFlow';

type ToolbarModel = {
  flowName: string;
  status: string;
  statusMain: string;
  statusSub?: string;
  dirty: boolean;
  savePhase: SaveFlowPhase;
  updatePending: boolean;
  validatePending: boolean;
  isLoading: boolean;
  isMdUp: boolean;
  simulatorEnabled: boolean;
  downloadingJson: boolean;
  moreToolsOpen: boolean;
  canPublish: boolean;
  isPublishing: boolean;
  publishReady: boolean;
};

type ToolbarActions = {
  onBack: () => void;
  onSave: () => void;
  onToggleSimulator: () => void;
  onOpenSimulator: () => void;
  onPublish: () => void;
  onDownload: () => void;
  onImport: () => void;
  onToggleTools: () => void;
  onOpenIndex: () => void;
};

function ToolbarStatus({ model }: { model: ToolbarModel }) {
  return (
    <Box sx={{ flex: 1, minWidth: 160 }}>
      <Typography variant="subtitle1" fontWeight={800} noWrap>
        {model.flowName}
      </Typography>
      <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexWrap: 'wrap' }}>
        <Chip label={model.statusMain} size="small" color={model.status === 'published' ? 'success' : 'default'} />
        {model.statusSub && <Chip label={model.statusSub} size="small" variant="outlined" />}
        {(model.savePhase !== 'idle' || model.updatePending) && (
          <Chip
            label={model.savePhase === 'validating' ? 'Validando…' : 'Guardando…'}
            size="small"
            color="primary"
            variant="outlined"
          />
        )}
        {!model.updatePending && model.dirty && (
          <Chip label="Cambios sin guardar" size="small" color="warning" variant="outlined" />
        )}
        <Typography variant="caption" color="text.secondary" component="span" sx={{ ml: 0.5 }}>
          Editor de conversación
        </Typography>
      </Box>
    </Box>
  );
}

function saveLabel(model: ToolbarModel) {
  if (model.savePhase === 'validating') return 'Validando…';
  if (model.savePhase === 'saving' || model.updatePending) return 'Guardando…';
  return 'Guardar cambios';
}

function ToolbarPrimaryActions({ model, actions }: { model: ToolbarModel; actions: ToolbarActions }) {
  return (
    <>
      <Button
        size="small"
        variant="contained"
        color="primary"
        startIcon={<Save />}
        disabled={!model.dirty || model.isLoading || model.savePhase !== 'idle' || model.updatePending || model.validatePending}
        onClick={actions.onSave}
      >
        {saveLabel(model)}
      </Button>
      <Button
        size="small"
        variant="outlined"
        startIcon={<PlayArrow />}
        onClick={() => (model.isMdUp ? actions.onToggleSimulator() : actions.onOpenSimulator())}
        sx={{ display: { xs: 'inline-flex', md: 'none' } }}
      >
        Probar
      </Button>
      {model.isMdUp && (
        <Button
          size="small"
          variant={model.simulatorEnabled ? 'contained' : 'outlined'}
          startIcon={<PlayArrow />}
          onClick={actions.onToggleSimulator}
        >
          {model.simulatorEnabled ? 'Pausa prueba' : 'Probar conversación'}
        </Button>
      )}
      <Button
        size="small"
        variant="contained"
        color="secondary"
        startIcon={<CloudUpload />}
        disabled={!model.canPublish || model.isPublishing || model.savePhase !== 'idle' || model.updatePending || !model.publishReady}
        onClick={actions.onPublish}
      >
        {model.isPublishing ? 'Publicando…' : 'Poner en vivo'}
      </Button>
    </>
  );
}

function ToolbarSecondaryActions({ model, actions }: { model: ToolbarModel; actions: ToolbarActions }) {
  return (
    <>
      {model.isMdUp && (
        <>
          <Button size="small" variant="outlined" startIcon={<Download />} onClick={actions.onDownload} disabled={model.downloadingJson}>
            Descargar JSON
          </Button>
          <Button size="small" variant="outlined" onClick={actions.onImport}>
            Importar JSON
          </Button>
        </>
      )}
      <Button
        size="small"
        variant={model.moreToolsOpen ? 'contained' : 'outlined'}
        color="inherit"
        startIcon={<Build />}
        onClick={actions.onToggleTools}
        sx={{ ml: { md: 0 }, order: { xs: 10, md: 0 } }}
      >
        Más herramientas
      </Button>
      {!model.isMdUp && (
        <Button size="small" variant="outlined" onClick={actions.onOpenIndex}>
          Índice
        </Button>
      )}
    </>
  );
}

export function ConversationEditorToolbar({ model, actions }: { model: ToolbarModel; actions: ToolbarActions }) {
  return (
    <Toolbar variant="dense" sx={{ gap: 1, flexWrap: 'wrap', minHeight: 56 }}>
      <IconButton edge="start" onClick={actions.onBack} size="small" aria-label="Volver">
        <ArrowBack />
      </IconButton>
      <ToolbarStatus model={model} />
      <ToolbarPrimaryActions model={model} actions={actions} />
      <ToolbarSecondaryActions model={model} actions={actions} />
    </Toolbar>
  );
}
