// Google clients from a service account.
// GOOGLE_SERVICE_ACCOUNT_JSON may hold the raw JSON key or its base64 encoding.
// Without it, falls back to GOOGLE_APPLICATION_CREDENTIALS (path to the key file).

const { google } = require('googleapis');
const { Readable } = require('node:stream');

function getAuth() {
  const scopes = ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive'];
  let raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (raw) {
    if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    return new google.auth.GoogleAuth({ credentials: JSON.parse(raw), scopes });
  }
  return new google.auth.GoogleAuth({ scopes });
}

function getSheetsClient(auth = getAuth()) {
  return google.sheets({ version: 'v4', auth });
}

/**
 * Saves uploaded CVs / company profiles to a Google Drive folder.
 * The folder must be in a *Shared drive* (Google Workspace) and shared with the
 * service account as Content manager: service accounts have no storage of their own.
 */
function createDriveFiles(folderId, auth = getAuth()) {
  const drive = google.drive({ version: 'v3', auth });
  return {
    async save(buffer, name, mimeType) {
      const res = await drive.files.create({
        requestBody: { name, parents: [folderId] },
        media: { mimeType, body: Readable.from(buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      return res.data.webViewLink || `https://drive.google.com/file/d/${res.data.id}/view`;
    },
  };
}

module.exports = { getAuth, getSheetsClient, createDriveFiles };
