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
// One-time: Function drop-down → setupApprovedColumn → Run. It adds an
// "Approved" column and fills Yes for every existing entry. After that, new
// form entries can only log in once someone types Yes (or picks it from the
// drop-down) in their Approved cell.
//
// How it works:
//   action=login     &token=<Google sign-in token>
//       → checks the token with Google and that the email is in the
//         directory with Approved = Yes; returns { member: true, session },
//         { member: false, pending: true } (entry not yet approved) or
//         { member: false } (not in the directory).
//   action=directory &session=<session>
//       → returns { csv } (approved entries only) for a valid session whose
//         email is still an approved member; else { error: 'session' }.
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
    var status = memberStatus_(table, user.email);
    if (status === 'pending') return { member: false, pending: true };
    if (status !== 'approved') return { member: false };
    return { member: true, session: makeSession_(user.email) };
}

// ── Directory: valid session → CSV ───────────────────────────────────
function directory_(session) {
    var email = checkSession_(session);
    if (!email) return { error: 'session' };
    var table = readDirectory_();
    if (memberStatus_(table, email) !== 'approved') return { error: 'session' }; // removed or unapproved
    return { csv: toCsv_(approvedOnly_(table)) };
}

// ── Helpers ──────────────────────────────────────────────────────────
function directorySheet_() {
    var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
    for (var i = 0; i < sheets.length; i++) {
        if (sheets[i].getSheetId() === DIRECTORY_SHEET_ID) return sheets[i];
    }
    throw new Error('Directory tab not found — check DIRECTORY_SHEET_ID');
}

function readDirectory_() {
    return directorySheet_().getDataRange().getDisplayValues();
}

// Index of the first header containing `word` (case-insensitive), or -1
function findCol_(headers, word) {
    for (var i = 0; i < headers.length; i++) {
        if (String(headers[i]).toLowerCase().indexOf(word) !== -1) return i;
    }
    return -1;
}

function isYes_(v) {
    return /^(yes|y|approved|true)$/i.test(String(v).trim());
}

// 'approved', 'pending' (in the directory but not approved) or 'none'.
// If there is no Approved column at all, nobody is approved (fail closed).
function memberStatus_(table, email) {
    if (!email || !table.length) return 'none';
    var emailCol = findCol_(table[0], 'email');
    var apprCol  = findCol_(table[0], 'approved');
    if (emailCol < 0) return 'none';
    email = String(email).trim().toLowerCase();
    var found = false;
    for (var r = 1; r < table.length; r++) {
        if (String(table[r][emailCol]).trim().toLowerCase() === email) {
            found = true;
            if (apprCol >= 0 && isYes_(table[r][apprCol])) return 'approved';
        }
    }
    return found ? 'pending' : 'none';
}

// Header row + approved rows only (unapproved / spam entries are never shown)
function approvedOnly_(table) {
    var apprCol = findCol_(table[0], 'approved');
    if (apprCol < 0) return [table[0]];
    return [table[0]].concat(table.slice(1).filter(function (row) {
        return isYes_(row[apprCol]);
    }));
}

// ── One-time setup: add "Approved" column, mark all existing entries Yes ──
function setupApprovedColumn() {
    var sh = directorySheet_();
    var lastCol = sh.getLastColumn(), lastRow = sh.getLastRow();
    var headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
    var col = findCol_(headers, 'approved');
    if (col < 0) {
        col = lastCol;                              // new column at the end
        sh.getRange(1, col + 1).setValue('Approved');
    }
    if (lastRow > 1) {
        var rng  = sh.getRange(2, col + 1, lastRow - 1, 1);
        var vals = rng.getValues();
        for (var i = 0; i < vals.length; i++) {
            if (!String(vals[i][0]).trim()) vals[i][0] = 'Yes';
        }
        rng.setValues(vals);
    }
    // Yes / No drop-down for future entries
    sh.getRange(2, col + 1, sh.getMaxRows() - 1, 1).setDataValidation(
        SpreadsheetApp.newDataValidation()
            .requireValueInList(['Yes', 'No'], true)
            .setAllowInvalid(true)
            .build());
    console.log('Approved column ready: ' + Math.max(lastRow - 1, 0) + ' existing entries marked Yes.');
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
