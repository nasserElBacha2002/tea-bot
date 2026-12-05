const ENABLED_KEY = 'tea:conversation-alerts-enabled';

export function getConversationAlertsEnabled(): boolean {
  try {
    const stored = localStorage.getItem(ENABLED_KEY);
    if (stored === null) return true;
    return stored === 'true';
  } catch {
    // Use the default alert preference when browser storage is unavailable.
    return true;
  }
}

export function setConversationAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');
  } catch (error) {
    // The in-memory preference remains usable when the browser denies persistent storage.
    console.warn('[conversation-alerts] localStorage write failed', error);
  }
}
