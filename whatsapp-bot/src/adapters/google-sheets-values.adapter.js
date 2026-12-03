import { google } from 'googleapis';
import { config } from '../config.js';

let client;

function getClient() {
  if (!client) {
    const auth = new google.auth.JWT({
      email: config.googleServiceAccountEmail,
      key: String(config.googlePrivateKey || '').replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    client = google.sheets({ version: 'v4', auth });
  }
  return client;
}

async function read(range) {
  const response = await getClient().spreadsheets.values.get({
    spreadsheetId: config.googleSheetsSpreadsheetId,
    range,
  });
  return Array.isArray(response.data?.values) ? response.data.values : [];
}

async function update(range, rows) {
  await getClient().spreadsheets.values.update({
    spreadsheetId: config.googleSheetsSpreadsheetId,
    range,
    valueInputOption: 'RAW',
    requestBody: { values: rows },
  });
}

async function append(range, rows) {
  const response = await getClient().spreadsheets.values.append({
    spreadsheetId: config.googleSheetsSpreadsheetId,
    range,
    valueInputOption: 'RAW',
    requestBody: { values: rows },
  });
  return response.data?.updates?.updatedRange || range;
}

async function batchUpdate(data) {
  await getClient().spreadsheets.values.batchUpdate({
    spreadsheetId: config.googleSheetsSpreadsheetId,
    requestBody: { valueInputOption: 'RAW', data },
  });
}

export default { read, update, append, batchUpdate };
