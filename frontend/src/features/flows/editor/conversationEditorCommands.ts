import type { Dispatch, SetStateAction } from 'react';
import type { Flow } from '../types/flow.types';
import { flowToConversationViewModel } from './model/conversationAdapters';
import type { ConversationValidationIssue } from './model/conversationValidation';
import {
  firstInvalidStepIdInDisplayOrder,
  listValidationIssueMessages,
} from './model/conversationValidation';
import {
  extractNodeIdFromBackendFlowError,
  mapBackendFlowErrorToUserMessage,
} from './model/mapBackendFlowError';
import {
  runLocalValidationBeforeSave,
  SAVE_MESSAGES,
  type SaveFlowPhase,
} from './model/conversationSaveFlow';
import type { ConversationViewModel } from './model/conversationViewModel';

export type EditorSnackbar = {
  open: boolean;
  message: string;
  severity: 'success' | 'error';
};

type ValidateResult = {
  valid: boolean;
  error?: string;
  errors?: Array<{ message?: string }>;
};

type SaveCommandInput = {
  remoteFlow: Flow;
  viewModel: ConversationViewModel;
  dirty: boolean;
  validationIssues: ConversationValidationIssue[];
  scrollToStep: (internalId: string, opts?: { focusMessage?: boolean }) => void;
  setSnackbar: Dispatch<SetStateAction<EditorSnackbar>>;
  setSavePhase: (phase: SaveFlowPhase) => void;
  validateFlow: (payload: Flow) => Promise<ValidateResult>;
  updateFlow: (payload: Flow) => Promise<Flow>;
  buildSavePayload: (flow: Flow) => Flow;
  hydrateFromServer: (viewModel: ConversationViewModel) => void;
};

export async function saveConversationDraft(input: SaveCommandInput) {
  if (!input.dirty) return;
  input.setSnackbar((current) => ({ ...current, open: false }));
  const local = runLocalValidationBeforeSave(input.viewModel, input.validationIssues);
  if (!local.ok) {
    if (local.focusStepId) input.scrollToStep(local.focusStepId, { focusMessage: true });
    input.setSnackbar({ open: true, message: local.message, severity: 'error' });
    return;
  }

  const payload = input.buildSavePayload(input.remoteFlow);
  let phase: SaveFlowPhase = 'validating';
  input.setSavePhase(phase);
  try {
    const res = await input.validateFlow(payload);
    if (!res.valid) {
      input.setSnackbar({
        open: true,
        message: res.error ?? SAVE_MESSAGES.serverValidationFailed,
        severity: 'error',
      });
      return;
    }

    phase = 'saving';
    input.setSavePhase(phase);
    const saved = await input.updateFlow(payload);
    input.hydrateFromServer(flowToConversationViewModel(saved));
    input.setSnackbar({
      open: true,
      message: SAVE_MESSAGES.success,
      severity: 'success',
    });
  } catch (e: unknown) {
    reportSaveFailure(e, phase, input);
  } finally {
    input.setSavePhase('idle');
  }
}

function reportSaveFailure(e: unknown, phase: SaveFlowPhase, input: SaveCommandInput) {
  const raw =
    (e as { response?: { data?: { error?: string } } }).response?.data?.error ??
    (e instanceof Error ? e.message : undefined);
  const vm = input.viewModel;
  const stepTitles = vm.steps.map((step) => ({ internalId: step.internalId, title: step.title }));
  const fallback = phase === 'saving' ? SAVE_MESSAGES.persistenceFailed : SAVE_MESSAGES.serverValidationFailed;
  const userMsg = raw ? mapBackendFlowErrorToUserMessage(raw, stepTitles) : fallback;
  const nodeId = raw ? extractNodeIdFromBackendFlowError(raw) : null;
  if (nodeId && vm.steps.some((step) => step.internalId === nodeId)) {
    input.scrollToStep(nodeId, phase === 'saving' ? { focusMessage: true } : undefined);
  }
  input.setSnackbar({ open: true, message: userMsg, severity: 'error' });
}

type ValidateCommandInput = {
  remoteFlow: Flow;
  viewModel: ConversationViewModel;
  validationIssues: ConversationValidationIssue[];
  scrollToStep: (internalId: string, opts?: { focusMessage?: boolean }) => void;
  setSnackbar: Dispatch<SetStateAction<EditorSnackbar>>;
  validateFlow: (payload: Flow) => Promise<ValidateResult>;
  buildSavePayload: (flow: Flow) => Flow;
};

export async function validateConversationDraft(input: ValidateCommandInput) {
  input.setSnackbar((current) => ({ ...current, open: false }));
  const vm = input.viewModel;
  if (input.validationIssues.length > 0) {
    const lines = listValidationIssueMessages(input.validationIssues);
    const first = firstInvalidStepIdInDisplayOrder(vm, input.validationIssues);
    if (first) input.scrollToStep(first, { focusMessage: true });
    input.setSnackbar({ open: true, message: lines.join('\n'), severity: 'error' });
    return;
  }

  try {
    const payload = input.buildSavePayload(input.remoteFlow);
    const res = await input.validateFlow(payload);
    if (!res.valid) {
      const serverLines = res.errors?.map((issue) => issue.message).filter(Boolean) ?? [];
      input.setSnackbar({
        open: true,
        message: serverLines.length ? serverLines.join('\n') : res.error ?? 'Revisá el flujo antes de publicar.',
        severity: 'error',
      });
      return;
    }
    input.setSnackbar({
      open: true,
      message: 'El borrador es válido según el servidor.',
      severity: 'success',
    });
  } catch (e: unknown) {
    const raw = e instanceof Error ? e.message : 'Error al validar';
    const userMsg = mapBackendFlowErrorToUserMessage(
      raw,
      vm.steps.map((step) => ({ internalId: step.internalId, title: step.title })),
    );
    const nodeId = extractNodeIdFromBackendFlowError(raw);
    if (nodeId && vm.steps.some((step) => step.internalId === nodeId)) input.scrollToStep(nodeId);
    input.setSnackbar({ open: true, message: userMsg, severity: 'error' });
  }
}
