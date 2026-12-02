import { Box, Paper, Stack, Typography } from '@mui/material';
import type { ConversationMessage } from '../types/conversation.types';
import { highlightTermInPlainText } from '../utils/searchHighlight';
import { messageEventLabel, senderTypeLabel } from '../utils/conversationUiLabels';
import {
  messageDisplayBody,
  messageHasVisibleBody,
  messageIsAttachmentOnly,
  type MessageBubbleRole,
} from '../utils/conversationMessageDisplay';
import { MessageInboundAttachments } from './MessageInboundAttachments';
import { MessageOutboundDelivery } from './MessageOutboundDelivery';
import { conversationUiDensity } from '../constants/conversationUiDensity';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function bubbleColors(isSystem: boolean, isUser: boolean, isAgent: boolean, neutral: boolean) {
  return {
    bgcolor: isSystem
      ? 'grey.200'
      : neutral || isUser
        ? 'background.paper'
        : isAgent
          ? 'success.light'
          : 'primary.light',
    color: neutral || isUser || isSystem ? 'text.primary' : 'primary.contrastText',
  };
}

function TimelineMessageBubble({
  msg,
  isUser,
  isSystem,
  isAgent,
  isLastInGroup,
  isFocus,
  intraSearchTerm,
  assignRef,
}: {
  msg: ConversationMessage;
  isUser: boolean;
  isSystem: boolean;
  isAgent: boolean;
  isLastInGroup: boolean;
  isFocus: boolean;
  intraSearchTerm: string;
  assignRef: (id: string, el: HTMLDivElement | null) => void;
}) {
  const attachmentOnly = messageIsAttachmentOnly(msg);
  const neutral = attachmentOnly && !isUser && !isSystem;
  const colors = bubbleColors(isSystem, isUser, isAgent, neutral);
  const align = isSystem ? 'center' : isUser ? 'flex-start' : 'flex-end';
  const body = messageDisplayBody(msg);
  return (
    <Box
      ref={(el: HTMLDivElement | null) => {
        assignRef(msg.id, el);
      }}
      sx={{ display: 'flex', justifyContent: align }}
    >
      <Paper
        elevation={0}
        sx={{
          outline: isFocus ? '2px solid' : undefined,
          outlineColor: isFocus ? 'warning.main' : undefined,
          px: neutral ? 0.75 : conversationUiDensity.bubblePaddingX,
          py: neutral ? 0.5 : conversationUiDensity.bubblePaddingY,
          maxWidth: neutral ? 'min(78%, 360px)' : '78%',
          width: 'fit-content',
          bgcolor: colors.bgcolor,
          color: colors.color,
          border: neutral ? 'none' : '1px solid',
          borderColor: 'divider',
          boxShadow: neutral ? 1 : 0,
          borderBottomLeftRadius: isUser && !isLastInGroup ? 6 : undefined,
          borderBottomRightRadius: !isUser && !isSystem && !isLastInGroup ? 6 : undefined,
        }}
      >
        {messageHasVisibleBody(msg) && (
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', fontSize: '0.875rem', lineHeight: 1.45 }}>
            {intraSearchTerm.trim().length >= 2 ? highlightTermInPlainText(body, intraSearchTerm) : body}
          </Typography>
        )}
        <MessageInboundAttachments message={msg} />
        {!isUser && !isSystem && <MessageOutboundDelivery message={msg} />}
      </Paper>
    </Box>
  );
}

export function TimelineMessageGroup({
  role,
  messages,
  highlightedMessageId,
  intraSearchTerm,
  assignRef,
}: {
  role: MessageBubbleRole;
  messages: ConversationMessage[];
  highlightedMessageId?: string | null;
  intraSearchTerm: string;
  assignRef: (id: string, el: HTMLDivElement | null) => void;
}) {
  const isUser = role === 'user';
  const isSystem = role === 'system';
  const isAgent = role === 'agent';
  const firstMsg = messages[0];
  return (
    <Stack
      key={firstMsg.id}
      spacing={conversationUiDensity.messageGapSameSender}
      sx={{ width: '100%' }}
    >
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{
          px: 0.5,
          textAlign: isSystem ? 'center' : isUser ? 'left' : 'right',
          fontSize: '0.75rem',
        }}
      >
        {messageEventLabel(firstMsg.metadata) ?? senderTypeLabel(firstMsg.senderType)} · {formatTime(firstMsg.createdAt)}
      </Typography>
      {messages.map((msg, index) => (
        <TimelineMessageBubble
          key={msg.id}
          msg={msg}
          isUser={isUser}
          isSystem={isSystem}
          isAgent={isAgent}
          isLastInGroup={index === messages.length - 1}
          isFocus={highlightedMessageId === msg.id}
          intraSearchTerm={intraSearchTerm}
          assignRef={assignRef}
        />
      ))}
    </Stack>
  );
}
