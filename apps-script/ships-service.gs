// ════════════════════════════════════════════════════════════════════
// Google Apps Script — Navy 1/97 Ships Service  (secure version)
// Paste this in Extensions → Apps Script in the Ships sheet.
// Deploy as Web App:  Execute as: Me   ·   Who has access: Anyone
// Redeploy with Deploy → Manage deployments → ✏️ Edit → Version: New version
// so the Web App URL in ships.html stays the same.
//
// Security: every add/remove must carry the user's Google sign-in token.
// The token is checked with Google (free), and the name + email are taken
// from Google — not from the request — so people can only change their own
// entries.
// ════════════════════════════════════════════════════════════════════

var SHEET_NAME = 'Sheet1'; // change if your sheet tab has a different name

// Same Google Client ID as js/auth.js on the website
var CLIENT_ID = '500661556440-th99atls21okui7ilhggf06dulkcrnua.apps.googleusercontent.com';

function json_(obj) {
    return ContentService
        .createTextOutput(JSON.stringify(obj))
        .setMimeType(ContentService.MimeType.JSON);
}

// Ask Google whether the sign-in token is genuine, unexpired and for our site.
// Returns { email, name } or null.
function verifyToken_(token) {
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
    return {
        email: String(info.email).toLowerCase(),
        name:  String(info.name || info.email).substring(0, 100)
    };
}

function doGet(e) {
    var params = e.parameter;
    var action = params.action || 'getAll';

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);

    // ── GET ALL — return all ship service records ─────────────────────
    // Response: { "vikrant": ["Name1","Name2"], "delhi": ["Name3"] }
    // (emails are never returned)
    if (action === 'getAll') {
        var data = sheet.getDataRange().getValues();
        var result = {};
        for (var i = 1; i < data.length; i++) { // skip header row
            var shipId = String(data[i][0]).trim();
            var name   = String(data[i][1]).trim();
            if (!shipId || !name) continue;
            if (!result[shipId]) result[shipId] = [];
            if (result[shipId].indexOf(name) === -1) {
                result[shipId].push(name);
            }
        }
        return json_(result);
    }

    return json_({ error: 'Unknown action' });
}

function doPost(e) {
    var params;
    try { params = JSON.parse(e.postData.contents); }
    catch (err) { return json_({ error: 'Bad request' }); }

    var action = params.action;
    var shipId = String(params.shipId || '');

    // Ship IDs on the website are short lowercase codes like "vikrant"
    if (!/^[a-z0-9_-]{1,40}$/.test(shipId)) {
        return json_({ error: 'Invalid ship' });
    }

    // Who is this really? Ignore any name/email sent by the browser.
    var user = verifyToken_(params.token);
    if (!user) {
        return json_({ error: 'Not signed in' });
    }
    // A leading ' stops names like "=SOMETHING()" being treated as sheet formulas
    var name  = /^[=+\-@]/.test(user.name) ? "'" + user.name : user.name;
    var email = user.email;

    // Only one change at a time, so two people clicking together can't clash
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
        var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
        var data  = sheet.getDataRange().getValues();

        if (action === 'add') {
            // Already recorded? (same ship + same email) — just refresh the name
            for (var i = 1; i < data.length; i++) {
                if (String(data[i][0]).trim() === shipId &&
                    String(data[i][2]).trim().toLowerCase() === email) {
                    sheet.getRange(i + 1, 2).setValue(name);
                    return json_({ status: 'already_exists' });
                }
            }
            sheet.appendRow([shipId, name, email]);
            return json_({ status: 'added' });
        }

        if (action === 'remove') {
            // Can only remove your own row (matched by the verified email)
            for (var j = data.length - 1; j >= 1; j--) {
                if (String(data[j][0]).trim() === shipId &&
                    String(data[j][2]).trim().toLowerCase() === email) {
                    sheet.deleteRow(j + 1);
                    return json_({ status: 'removed' });
                }
            }
            return json_({ status: 'not_found' });
        }

        return json_({ error: 'Unknown action' });
    } finally {
        lock.releaseLock();
    }
}

// Run this once from the editor (function drop-down → authorizeOnce → Run)
// to make Google ask for the "connect to an external service" permission
// that the sign-in check needs. Deploying alone does not ask for it.
function authorizeOnce() {
    UrlFetchApp.fetch('https://www.google.com');
}
