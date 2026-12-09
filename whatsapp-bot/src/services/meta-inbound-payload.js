const META_TEXT_EXTRACTORS = Object.freeze({
  text: (message) => message.text?.body ?? null,
  button: (message) => message.button?.text ?? null,
  interactive: (message) => {
    const interactive = message.interactive;
    if (interactive?.type === 'button_reply') return interactive.button_reply?.title ?? null;
    if (interactive?.type === 'list_reply') return interactive.list_reply?.title ?? null;
    return null;
  },
});

/**
 * @param {object | null | undefined} message
 * @returns {string | null}
 */
export function extractTextFromMetaMessage(message) {
  if (!message || typeof message !== 'object') return null;
  const type = message.type;
  if (typeof type !== 'string') return null;
  const extractor = Object.prototype.hasOwnProperty.call(META_TEXT_EXTRACTORS, type)
    ? META_TEXT_EXTRACTORS[type]
    : null;
  if (!extractor) return null;
  const text = extractor(message);
  if (text == null || text === '') return null;
  return text;
}

function metaInboundItemFromMessage(message) {
  const from = message?.from;
  return {
    message,
    from,
    userId: from ? `meta:${from}` : 'meta:unknown',
    type: message?.type,
    messageId: message?.id,
  };
}

/**
 * Recorre el payload en el mismo orden que el webhook original (sin materializar todo antes de procesar).
 * @param {object | null | undefined} body
 */
export function* iterateMetaInboundMessages(body) {
  if (body?.object !== 'whatsapp_business_account') return;
  for (const entry of body.entry || []) {
    for (const change of entry?.changes || []) {
      if (change.field !== 'messages') continue;
      for (const message of change.value?.messages || []) {
        yield metaInboundItemFromMessage(message);
      }
    }
  }
}