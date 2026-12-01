// ════════════════════════════════════════════════════════════════════
// Google Apps Script — Navy 1/97 Members-only Directory
//
// Put this in the DIRECTORY spreadsheet (the one the directory Google Form
// writes to): Extensions → Apps Script → paste → Save.
//
// One-time setup:
//   1. Function drop-down → authorizeOnce → Run → Allow.
//   2. Deploy → New deployment → ⚙️ Web app
//        Execute as: Me    ·    Who has access: Anyone
//      Copy the Web App URL and send it to be put in js/config.js.
// Later changes: Deploy → Manage deployments → ✏️ → Version: New version
// (keeps the same URL).
//
// How it works:
//   action=login     &token=<Google sign-in token>
//       → checks the token with Google and that the email is in the
//         directory; returns { member: true, session } or { member: false }.
//   action=directory &session=<session>
//       → returns { csv } (the directory tab as CSV) only for a valid session
//         whose email is still in the directory; else { error: 'session' }.
// Sessions last 30 days and are signed with a secret kept in this script's
// properties (created automatically; never sent anywhere).
// ════════════════════════════════════════════════════════════════════

// Same Google Client ID as js/auth.js on the website
var CLIENT_ID = '500661556440-th99atls21okui7ilhggf06dulkcrnua.apps.googleusercontent.com';

// The directory tab — the same one that used to be published as CSV (gid=1459106869)
var DIRECTORY_SHEET_ID = 1459106869;

var SESSION_DAYS = 30;

function json_(obj) {
    return ContentService
        .createTextOutput(JSON.stringify(obj))
        .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
    var p = (e && e.parameter) || {};
    try {
        if (p.action === 'login')     return json_(login_(p.token));
        if (p.action === 'directory') return json_(directory_(p.session));
        return json_({ error: 'Unknown action' });
    } catch (err) {
        console.error(err);
        return json_({ error: 'server' });
    }
}

// ── Login: Google token → member session ─────────────────────────────
function login_(token) {
    var user = verifyGoogleToken_(token);
    if (!user) return { error: 'token' };
    var table = readDirectory_();
    if (!isMember_(table, user.email)) return { member: false, email: user.email };
    return { member: true, session: makeSession_(user.email) };
}

// ── Directory: valid session → CSV ───────────────────────────────────
function directory_(session) {
    var email = checkSession_(session);
    if (!email) return { error: 'session' };
    var table = readDirectory_();
    if (!isMember_(table, email)) return { error: 'session' }; // removed from directory
    return { csv: toCsv_(table) };
}

// ── Helpers ──────────────────────────────────────────────────────────
function readDirectory_() {
    var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
    for (var i = 0; i < sheets.length; i++) {
        if (sheets[i].getSheetId() === DIRECTORY_SHEET_ID) {
            return sheets[i].getDataRange().getDisplayValues();
        }
    }
    throw new Error('Directory tab not found — check DIRECTORY_SHEET_ID');
}

function isMember_(table, email) {
    if (!email || !table.length) return false;
    var headers = table[0], col = -1;
    for (var i = 0; i < headers.length; i++) {
        if (String(headers[i]).toLowerCase().indexOf('email') !== -1) { col = i; break; }
    }
    if (col < 0) return false;
    email = String(email).trim().toLowerCase();
    for (var r = 1; r < table.length; r++) {
        if (String(table[r][col]).trim().toLowerCase() === email) return true;
    }
    return false;
}

function toCsv_(table) {
    return table.map(function (row) {
        return row.map(function (v) {
            // one line per row: the website's parser reads line by line
            var s = String(v).replace(/[\r\n]+/g, ' ');
            return '"' + s.replace(/"/g, '""') + '"';
        }).join(',');
    }).join('\n');
}

// Ask Google whether the sign-in token is genuine, unexpired and for our site
function verifyGoogleToken_(token) {
    if (!token || typeof token !== 'string') return null;
    var res = UrlFetchApp.fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
        { muteHttpExceptions: true }
    );
    if (res.getResponseCode() !== 200) return null;
    var info = JSON.parse(res.getContentText());
    if (info.aud !== CLIENT_ID) return null;
    if (String(info.email_verified) !== 'true') return null;
    if (Number(info.exp) * 1000 < Date.now()) return null;
    return { email: String(info.email).toLowerCase() };
}

// Session = base64(email|expiry) + "." + HMAC signature
function secret_() {
    var props = PropertiesService.getScriptProperties();
    var s = props.getProperty('SESSION_SECRET');
    if (!s) {
        s = Utilities.getUuid() + Utilities.getUuid();
        props.setProperty('SESSION_SECRET', s);
    }
    return s;
}

function sign_(text) {
    return Utilities.base64EncodeWebSafe(
        Utilities.computeHmacSha256Signature(text, secret_()));
}

function makeSession_(email) {
    var exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
    var body = Utilities.base64EncodeWebSafe(email + '|' + exp);
    return body + '.' + sign_(body);
}

function checkSession_(session) {
    if (!session || typeof session !== 'string') return null;
    var parts = session.split('.');
    if (parts.length !== 2 || sign_(parts[0]) !== parts[1]) return null;
    var text = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
    var bits = text.split('|');
    if (bits.length !== 2 || Number(bits[1]) < Date.now()) return null;
    return bits[0];
}

// To log everyone out (e.g. if a session leaked): run this once.
function resetAllSessions() {
    PropertiesService.getScriptProperties().deleteProperty('SESSION_SECRET');
}

// Run once from the editor so Google asks for the permission to contact
// Google's sign-in check (deploying alone does not ask).
function authorizeOnce() {
    UrlFetchApp.fetch('https://www.google.com');
    readDirectory_();
}
