// ════════════════════════════════════════════════════════════════════
// auth.js — 1/97 Batch Website · Shared Google Auth State
// ════════════════════════════════════════════════════════════════════

const GOOGLE_CLIENT_ID = '500661556440-th99atls21okui7ilhggf06dulkcrnua.apps.googleusercontent.com';
const STORAGE_KEY      = 'navy_google_user';
const TOKEN_KEY        = 'navy_google_token'; // Google sign-in proof, sent to the Ships script
const SESSION_KEY      = 'navy_session';      // 30-day member session from the directory script

var NavAuth = (function () {
    var _user = null; // { name, email, picture }

    function _loadFromStorage() {
        try {
            var stored = localStorage.getItem(STORAGE_KEY);
            if (stored) {
                var parsed = JSON.parse(stored);
                // A login from before the members-only directory has no session — sign in again
                if (parsed && parsed.email && parsed.name && localStorage.getItem(SESSION_KEY)) {
                    _user = parsed;
                    return true;
                }
            }
        } catch(e) {}
        return false;
    }

    function _saveToStorage(user) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(user)); } catch(e) {}
    }

    function _clearStorage() {
        try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(SESSION_KEY); } catch(e) {}
    }

    function _esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function _updateNavbar(user) {
        var attempts = 0;
        var poll = setInterval(function () {
            var loginBtn = document.querySelector('.btn-login');
            var existingBadge = document.getElementById('nav-user-badge');

            if (user) {
                if (existingBadge) { clearInterval(poll); return; }
                if (loginBtn) {
                    clearInterval(poll);
                    loginBtn.outerHTML =
                        '<div class="nav-user-badge" id="nav-user-badge">' +
                            '<img src="' + _esc(user.picture || '') + '" alt="' + _esc(user.name) + '" ' +
                                 'onerror="this.src=\'https://ui-avatars.com/api/?name=' + encodeURIComponent(user.name).replace(/'/g, '%27') + '&background=1B3A6B&color=C9A84C&size=32\'">' +
                            '<span class="nav-user-name">' + _esc(user.name.split(' ')[0]) + '</span>' +
                            '<button class="nav-signout-btn" onclick="NavAuth.signOut()" title="Sign Out">' +
                                '<i class="fa fa-sign-out-alt"></i>' +
                            '</button>' +
                        '</div>';

                    if (!document.getElementById('nav-auth-style')) {
                        var style = document.createElement('style');
                        style.id  = 'nav-auth-style';
                        style.textContent =
                            '.nav-user-badge{display:flex;align-items:center;gap:.4rem;' +
                                'background:rgba(255,255,255,.08);border:1px solid rgba(201,168,76,.3);' +
                                'border-radius:24px;padding:.25rem .75rem .25rem .25rem;cursor:default;}' +
                            '.nav-user-badge img{width:28px;height:28px;border-radius:50%;' +
                                'border:1.5px solid var(--gold,#C9A84C);flex-shrink:0;}' +
                            '.nav-user-name{color:#fff;font-size:.8rem;font-weight:600;' +
                                'max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
                            '.nav-signout-btn{background:none;border:none;color:rgba(255,255,255,.4);' +
                                'font-size:.72rem;cursor:pointer;padding:0 0 0 .35rem;' +
                                'transition:.2s;line-height:1;}' +
                            '.nav-signout-btn:hover{color:#e74c3c;}' +
                            '@media(max-width:991px){.nav-user-badge{margin:.5rem 1rem;}}';
                        document.head.appendChild(style);
                    }
                }
            } else {
                if (existingBadge) {
                    existingBadge.outerHTML = '<a href="/login.html" class="btn-login">Member Login</a>';
                }
                if (loginBtn) { clearInterval(poll); }
            }
            if (++attempts > 35) clearInterval(poll);
        }, 100);
    }

    function _parseJwt(token) {
        try {
            var base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
            return JSON.parse(decodeURIComponent(escape(window.atob(base64))));
        } catch(e) { 
            try {
                var base64Alt = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
                return JSON.parse(atob(base64Alt));
            } catch(err) { return null; }
        }
    }

    // ── Members-only directory (Apps Script, see apps-script/directory-service.gs) ──
    function _api() {
        var u = (typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.directoryApi) || '';
        return /^https:\/\//.test(u) ? u : '';   // ignore the placeholder until the URL is set
    }

    // Ask the directory script whether this Google account is a member.
    // On success it returns a 30-day member session, stored for later calls.
    function _loginWithScript(credential, callback) {
        var api = _api();
        if (!api) { alert('Member login is not set up yet. Please try again later.'); return; }
        fetch(api + '?action=login&token=' + encodeURIComponent(credential))
            .then(function (res) { return res.json(); })
            .then(function (d) {
                _forgetGoogleChoice();
                if (d && d.member === true && d.session) {
                    try { localStorage.setItem(SESSION_KEY, d.session); } catch (e) {}
                    callback(true);
                } else if (d && d.member === false && d.pending) {
                    alert('Your directory entry is waiting for approval by the batch admin. ' +
                          'You will be able to log in once it is approved.');
                } else if (d && d.member === false) {
                    callback(false);
                } else {
                    throw new Error((d && d.error) || 'bad response');
                }
            })
            .catch(function (err) {
                // Fail closed: if membership can't be checked, don't log anyone in
                _forgetGoogleChoice();
                var code = (err && err.message) || 'network';
                if (code === 'Failed to fetch' || /JSON/i.test(code)) code = 'network';
                console.warn('NavAuth: membership check failed — login blocked', err);
                alert(code === 'token'
                    ? 'Google sign-in could not be confirmed. Please try again.'
                    : 'Could not verify your membership right now. Please try again in a minute. (code: ' + code + ')');
            });
    }

    // Stop Google auto-picking the same account next time, so a different
    // account can be chosen after a failed or rejected login.
    function _forgetGoogleChoice() {
        try {
            if (typeof google !== 'undefined' && google.accounts && google.accounts.id) {
                google.accounts.id.disableAutoSelect();
            }
        } catch (e) {}
    }

    var _dirPromise = null;

    _loadFromStorage();

    return {
        init: function (onLogin) {
            if (_loadFromStorage()) {
                _updateNavbar(_user);
                if (typeof onLogin === 'function') onLogin(_user);
                return _user;
            } else {
                _updateNavbar(null);
                return null;
            }
        },

        handleCredential: function (response, redirectTo) {
            if (!response || !response.credential) return;
            var payload = _parseJwt(response.credential);
            if (!payload) return;

            var pendingUser = {
                name:    payload.name || payload.given_name || 'Member',
                email:   payload.email,
                picture: payload.picture
            };

            _loginWithScript(response.credential, function(isVerified) {
                if (!isVerified) {
                    document.dispatchEvent(new CustomEvent('navauth:rejected', {
                        detail: { email: pendingUser.email }
                    }));
                    return;
                }

                _user = pendingUser;
                _saveToStorage(_user);
                try { localStorage.setItem(TOKEN_KEY, response.credential); } catch(e) {}
                _updateNavbar(_user);

                document.dispatchEvent(new CustomEvent('navauth:login', { detail: { user: _user } }));

                if (redirectTo) {
                    window.location.href = redirectTo;
                } else if (typeof window._onNavAuthLogin === 'function') {
                    window._onNavAuthLogin(_user);
                }
            });
        },

        signOut: function () {
            if (typeof google !== 'undefined' && google.accounts && google.accounts.id && _user) {
                try {
                    google.accounts.id.disableAutoSelect();
                    google.accounts.id.revoke(_user.email, function() {});
                } catch(e) {}
            }
            _clearStorage();
            _user = null;

            document.dispatchEvent(new CustomEvent('navauth:signout', { detail: {} }));
            window.location.reload();
        },

        // Returns the Google sign-in token if it is still valid (they last ~1 hour), else null
        getToken: function () {
            try {
                var t = localStorage.getItem(TOKEN_KEY);
                if (!t) return null;
                var p = _parseJwt(t);
                if (!p || !p.exp || p.exp * 1000 < Date.now() + 60000) return null;
                return t;
            } catch(e) { return null; }
        },

        // Members-only directory as CSV text. Rejects with Error('login') when
        // the visitor must sign in (no session, expired, or no longer a member).
        getDirectoryCSV: function () {
            if (_dirPromise) return _dirPromise;
            var api = _api(), session = null;
            try { session = localStorage.getItem(SESSION_KEY); } catch (e) {}
            if (!api || !session) return Promise.reject(new Error('login'));
            _dirPromise = fetch(api + '?action=directory&session=' + encodeURIComponent(session))
                .then(function (res) { return res.json(); })
                .then(function (d) {
                    if (d && typeof d.csv === 'string') return d.csv;
                    if (d && d.error === 'session') {
                        _clearStorage(); _user = null; _updateNavbar(null);
                        throw new Error('login');
                    }
                    throw new Error('failed');
                });
            _dirPromise.catch(function () { _dirPromise = null; });
            return _dirPromise;
        },

        // Forget the local login without reloading (used before asking to sign in again)
        clearLocal: function () {
            _clearStorage();
            _user = null;
        },

        getUser: function () { 
            if (!_user) _loadFromStorage();
            return _user; 
        },

        isLoggedIn: function () { 
            if (!_user) _loadFromStorage();
            return _user !== null; 
        },

        clientId: GOOGLE_CLIENT_ID
    };
})();

// ── Global rejection handler ──────────────────────────────────────────
document.addEventListener('navauth:rejected', function(e) {
    var isLoginPage = window.location.pathname.indexOf('login.html') !== -1;
    if (!isLoginPage) {
        var email = (e.detail && e.detail.email) ? e.detail.email : '';
        window.location.href = 'login.html?rejected=1&email=' + encodeURIComponent(email);
    }
});

window.addEventListener('storage', function(e) {
    if (e.key === STORAGE_KEY) {
        if (e.newValue) {
            NavAuth.init(function(u) {
                document.dispatchEvent(new CustomEvent('navauth:login', { detail: { user: u } }));
            });
        } else {
            NavAuth.init();
            document.dispatchEvent(new CustomEvent('navauth:signout', { detail: {} }));
        }
    }
});

(function() {
    function fireReady() {
        var user = NavAuth.init();
        document.dispatchEvent(new CustomEvent('navauth:ready', { detail: { user: user } }));
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', fireReady);
    } else {
        fireReady();
    }
})();