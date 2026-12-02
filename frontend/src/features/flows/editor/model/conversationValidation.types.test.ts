import { describe, expect, it } from 'vitest';
import type { ConversationValidationIssue } from './conversationValidation.types';

describe('conversationValidation.types', () => {
  it('conserva el código y el paso de un aviso', () => {
    const issue: ConversationValidationIssue = {
      code: 'STEP_MESSAGE_EMPTY',
      message: 'Escribí el mensaje',
      stepInternalId: 'welcome',
    };
    expect(issue.code).toBe('STEP_MESSAGE_EMPTY');
    expect(issue.stepInternalId).toBe('welcome');
  });
});
