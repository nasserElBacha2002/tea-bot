import sheetValues from '../adapters/google-sheets-values.adapter.js';
import { config } from '../config.js';
import { sanitizeSheetRow } from '../utils/sheet-value-sanitizer.js';

export function columnToLetter(index) {
  let n = index + 1;
  let label = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

export class GoogleSheetsService {
  /** @param {typeof sheetValues} [values] */
  constructor(values = sheetValues) {
    this.values = values;
  }

  isEnabled() {
    return Boolean(config.googleSheetsEnabled);
  }

  _requiredKeys() {
    return [
      'googleSheetsSpreadsheetId',
      'googleSheetsTabName',
      'googleServiceAccountEmail',
      'googlePrivateKey',
    ];
  }

  hasRequiredConfig() {
    return this._requiredKeys().every((key) => Boolean(config[key]));
  }

  missingConfigKeys() {
    const mapping = {
      googleSheetsSpreadsheetId: 'GOOGLE_SHEETS_SPREADSHEET_ID',
      googleSheetsTabName: 'GOOGLE_SHEETS_TAB_NAME',
      googleServiceAccountEmail: 'GOOGLE_SERVICE_ACCOUNT_EMAIL',
      googlePrivateKey: 'GOOGLE_PRIVATE_KEY',
    };
    return this._requiredKeys()
      .filter((key) => !config[key])
      .map((key) => mapping[key] || key);
  }

  async readTabValues(tabName) {
    if (!this.hasRequiredConfig()) return [];
    const targetTab = String(tabName || config.googleSheetsTabName || '').trim();
    if (!targetTab) return [];
    return this.values.read(`${targetTab}!A:Z`);
  }

  /**
   * Garantiza headers presentes. Agrega columnas faltantes al final sin duplicar.
   * @returns {Promise<{ headers: string[], emailColumnIndex: number }>}
   */
  async ensureHeaderColumns(tabName, expectedHeaders = []) {
    const targetTab = String(tabName || config.googleSheetsTabName || '').trim();
    if (!targetTab || !Array.isArray(expectedHeaders) || expectedHeaders.length === 0) {
      return { headers: expectedHeaders, emailColumnIndex: -1 };
    }

    const values = await this.readTabValues(targetTab);
    const existing = Array.isArray(values[0]) ? values[0] : [];
    const headers = existing.length ? [...existing] : [...expectedHeaders];
    for (const header of expectedHeaders) {
      if (!headers.includes(header)) headers.push(header);
    }
    if (existing.length === 0) {
      await this.values.update(`${targetTab}!A1`, [headers]);
    } else if (headers.length > existing.length) {
      const endCol = columnToLetter(headers.length - 1);
      await this.values.update(`${targetTab}!A1:${endCol}1`, [headers]);
    }
    return { headers, emailColumnIndex: headers.indexOf('Email') };
  }

  async ensureHeaders(tabName, headers) {
    if (!this.isEnabled() || !this.hasRequiredConfig()) return;
    await this.ensureHeaderColumns(tabName, headers);
  }

  async updateCell(tabName, a1Range, value) {
    if (!this.hasRequiredConfig()) {
      return { skipped: true, reason: 'missing_config', missingKeys: this.missingConfigKeys() };
    }
    const targetTab = String(tabName || config.googleSheetsTabName || '').trim();
    if (!targetTab) return { skipped: true, reason: 'missing_tab_name' };
    const [safeValue] = sanitizeSheetRow([value]);
    await this.values.update(`${targetTab}!${a1Range}`, [[safeValue]]);
    return { skipped: false, updated: true };
  }

  async appendRow({ rowValues, tabName, headers = [] }) {
    if (!this.isEnabled()) return { skipped: true, reason: 'disabled' };
    if (!this.hasRequiredConfig()) {
      return { skipped: true, reason: 'missing_config', missingKeys: this.missingConfigKeys() };
    }
    const targetTab = String(tabName || config.googleSheetsTabName || '').trim();
    if (!targetTab) return { skipped: true, reason: 'missing_tab_name' };
    await this.ensureHeaderColumns(targetTab, headers);
    const updatedRange = await this.values.append(`${targetTab}!A:Z`, [sanitizeSheetRow(rowValues)]);
    return { skipped: false, updatedRange };
  }

  async appendConversationRow(rowValues, options = {}) {
    const result = await this.appendRow({
      rowValues,
      tabName: options.tabName || config.googleSheetsTabName,
      headers: options.headers || [],
    });
    return result;
  }

  async updateRowRange(tabName, a1Range, rowValues) {
    if (!this.hasRequiredConfig()) {
      return { skipped: true, reason: 'missing_config', missingKeys: this.missingConfigKeys() };
    }
    const targetTab = String(tabName || config.googleSheetsTabName || '').trim();
    if (!targetTab) return { skipped: true, reason: 'missing_tab_name' };
    await this.values.update(`${targetTab}!${a1Range}`, [sanitizeSheetRow(rowValues)]);
    return { skipped: false, updated: true };
  }

  /**
   * Actualiza solo celdas gestionadas por el bot, preservando columnas administrativas.
   */
  async updateManagedCells(tabName, headers, sheetRowNumber, updatesByHeader = {}) {
    if (!this.hasRequiredConfig()) {
      return { skipped: true, reason: 'missing_config', missingKeys: this.missingConfigKeys() };
    }
    const targetTab = String(tabName || config.googleSheetsTabName || '').trim();
    if (!targetTab || !sheetRowNumber) {
      return { skipped: true, reason: 'missing_target' };
    }
    const entries = Object.entries(updatesByHeader).filter(([header]) => headers.includes(header));
    if (entries.length === 0) {
      return { skipped: true, reason: 'no_managed_cells' };
    }
    const data = [];
    for (const [header, value] of entries) {
      const idx = headers.indexOf(header);
      if (idx < 0) continue;
      data.push({
        range: `${targetTab}!${columnToLetter(idx)}${sheetRowNumber}`,
        values: [[sanitizeSheetRow([value])[0]]],
      });
    }
    if (data.length === 0) {
      return { skipped: true, reason: 'no_managed_cells' };
    }
    await this.values.batchUpdate(data);
    return { skipped: false, updated: true, cells: data.length };
  }
}

const googleSheetsService = new GoogleSheetsService();
export default googleSheetsService;
