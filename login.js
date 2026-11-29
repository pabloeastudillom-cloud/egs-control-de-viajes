// ========== UNIFIED INTELLIGENT LOGIN PAGE — EGS CONTROL DE VIAJES ==========
const Login = {
    render() {
        const container = document.getElementById('login-screen');
        container.innerHTML = `
            <div class="login-topbar">
                <button class="btn btn-secondary btn-sm theme-toggle-btn" onclick="ThemeManager.toggle()">
                    <span class="theme-icon"></span>
                    <span class="theme-label">Modo Claro</span>
                </button>
            </div>

            <div class="login-container">
                <div class="login-card login-card-executive">
                    <div class="login-hero-banner">
                        <img src="assets/egs-hero-banner.jpg?v=34" alt="Blvd. Abelardo L. Rodríguez, Hermosillo" class="login-hero-img" onerror="this.style.display='none'">
                        <div class="login-hero-scrim"></div>
                        <div class="login-hero-badge">
                            <img src="icon-192.png" alt="EGS" onerror="this.style.display='none'">
                        </div>
                    </div>

                    <div class="login-card-body">
                        <div class="login-logo">
                            <div class="login-kicker">EGS · Movilidad Corporativa</div>
                            <h1 class="login-title">EGS — Control de Viajes</h1>
                            <p class="login-subtitle">Portal de Comprobación de Viajes y Reembolsos</p>
                        </div>

                        <!-- Unified Intelligent Login Form -->
                        <div id="unified-login-form">
                            <form onsubmit="Login.handleLogin(event)">
                                <div class="form-group" style="margin-bottom: 14px;">
                                    <label class="form-label" for="login-identifier">Número de cuenta</label>
                                    <input class="form-input" type="text" id="login-identifier" placeholder="Ej: EMP-001" required autocomplete="username">
                                </div>
                                <div class="form-group" style="margin-bottom: 14px;">
                                    <label class="form-label" for="login-password">Contraseña</label>
                                    <div class="password-wrap">
                                        <input class="form-input" type="password" id="login-password" placeholder="Ingresa tu contraseña" required autocomplete="current-password">
                                        <button type="button" class="password-toggle" onclick="Login.togglePass('login-password')" aria-label="Mostrar contraseña">
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                        </button>
                                    </div>
                                </div>
                                <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 0.82rem; color: var(--text-secondary); cursor: pointer; margin-bottom: 10px;">
                                    <input type="checkbox" id="login-remember" checked>
                                    <span>Mantener sesión iniciada en este dispositivo</span>
                                </label>
                                <div id="login-error" class="login-error" style="display: none;"></div>
                                <button type="submit" class="btn btn-primary" id="login-submit-btn" style="width: 100%; margin-top: 8px;">Iniciar Sesión</button>
                                <button type="button" class="login-help-link" onclick="Login.showRecovery('request')">
                                    ¿Olvidaste tu número de cuenta o contraseña?
                                </button>
                            </form>
                        </div>

                        <!-- 2FA Verification Form -->
                        <div id="twofa-form" style="display: none;">
                            <button type="button" class="login-back" onclick="Login.showLoginForm()">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
                                Volver al inicio de sesión
                            </button>
                            <h2 class="login-form-title">Verificación en Dos Pasos (2FA)</h2>
                            <p style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 14px;">
                                Ingresa el código de 6 dígitos de tu app de autenticación (Google Authenticator / Microsoft Authenticator).
                            </p>
                            <form onsubmit="Login.handle2FA(event)">
                                <div class="form-group" style="margin-bottom: 14px;">
                                    <label class="form-label" for="login-2fa-code">Código de 6 dígitos</label>
                                    <input class="form-input tabular-nums" type="text" inputmode="numeric" id="login-2fa-code" maxlength="7" required autocomplete="one-time-code" placeholder="000000" style="font-size: 1.25rem; font-weight: 700; letter-spacing: 0.16em; text-align: center;">
                                </div>
                                <div id="login-2fa-error" class="login-error" style="display: none;"></div>
                                <button type="submit" class="btn btn-primary" id="login-2fa-btn" style="width: 100%; margin-top: 8px;">Verificar e Ingresar</button>
                            </form>
                        </div>

                        <!-- Secure Account Recovery Form -->
                        <div id="recovery-form" style="display: none;">
                            <button class="login-back" onclick="Login.showLoginForm()">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
                                Volver al inicio de sesión
                            </button>
                            <h2 class="login-form-title">Recuperar Acceso</h2>
                            <div class="recovery-tabs">
                                <button type="button" class="recovery-tab active" id="tab-rec-request" onclick="Login.switchRecoveryTab('request')">Solicitar código</button>
                                <button type="button" class="recovery-tab" id="tab-rec-verify" onclick="Login.switchRecoveryTab('verify')">Tengo un código</button>
                            </div>

                            <!-- Step 1: Request OTP from Admin -->
                            <form id="rec-request-panel" onsubmit="Login.handleRecoveryRequest(event)">
                                <p style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 14px;">
                                    Ingresa tu <strong>nombre completo</strong> o tu <strong>número de cuenta</strong>. El administrador validará tu identidad y te entregará un código de 6 dígitos (válido por 15 min).
                                </p>
                                <div class="form-group" style="margin-bottom: 12px;">
                                    <label class="form-label" for="rec-identifier">Nombre completo o número de cuenta</label>
                                    <input class="form-input" type="text" id="rec-identifier" placeholder="Ej: Carlos López o EMP-001" required autocomplete="off">
                                </div>
                                <div class="form-group" style="margin-bottom: 14px;">
                                    <label class="form-label" for="rec-note">Sede o turno (ayuda a verificarte)</label>
                                    <input class="form-input" type="text" id="rec-note" placeholder="Ej: Hermosillo · Turno matutino">
                                </div>
                                <div id="rec-request-msg" style="display: none;"></div>
                                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 8px;">Enviar Solicitud Segura</button>
                            </form>

                            <!-- Step 2: Enter 6-digit OTP & New Password -->
                            <form id="rec-verify-panel" style="display: none;" onsubmit="Login.handleRecoveryVerify(event)">
                                <p style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 14px;">
                                    Ingresa el código temporal que te proporcionó el administrador y crea tu nueva contraseña personal.
                                </p>
                                <div class="form-group" style="margin-bottom: 12px;">
                                    <label class="form-label" for="rec-code">Código temporal (6 dígitos)</label>
                                    <input class="form-input tabular-nums" type="text" id="rec-code" placeholder="Ej: 482-910" maxlength="9" required autocomplete="off" style="font-size: 1.15rem; font-weight: 700; letter-spacing: 0.1em; text-align: center;">
                                </div>
                                <div class="form-group" style="margin-bottom: 12px;">
                                    <label class="form-label" for="rec-new-pass">Nueva contraseña (mín. 6 caracteres)</label>
                                    <input class="form-input" type="password" id="rec-new-pass" placeholder="Tu nueva contraseña" minlength="6" required>
                                </div>
                                <div class="form-group" style="margin-bottom: 14px;">
                                    <label class="form-label" for="rec-confirm-pass">Confirmar nueva contraseña</label>
                                    <input class="form-input" type="password" id="rec-confirm-pass" placeholder="Repite tu contraseña" minlength="6" required>
                                </div>
                                <div id="rec-verify-msg" style="display: none;"></div>
                                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 8px;">Restablecer e Ingresar</button>
                            </form>
                        </div>
                    </div>
                </div>
                <p class="login-footer">EGS Control de Viajes · Plataforma Corporativa</p>
            </div>
        `;
        setTimeout(() => document.getElementById('login-identifier')?.focus(), 50);
    },

    togglePass(inputId) {
        const el = document.getElementById(inputId);
        if (!el) return;
        el.type = el.type === 'password' ? 'text' : 'password';
    },

    showLoginForm() {
        this._pending2FA = null;
        document.getElementById('unified-login-form').style.display = '';
        document.getElementById('recovery-form').style.display = 'none';
        const twofa = document.getElementById('twofa-form');
        if (twofa) twofa.style.display = 'none';
        document.getElementById('login-error').style.display = 'none';
        const submitBtn = document.getElementById('login-submit-btn');
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Iniciar Sesión'; }
        document.getElementById('login-identifier')?.focus();
    },

    show2FAForm() {
        document.getElementById('unified-login-form').style.display = 'none';
        document.getElementById('recovery-form').style.display = 'none';
        const twofa = document.getElementById('twofa-form');
        if (twofa) twofa.style.display = '';
        const err = document.getElementById('login-2fa-error');
        if (err) err.style.display = 'none';
        const codeEl = document.getElementById('login-2fa-code');
        if (codeEl) { codeEl.value = ''; codeEl.focus(); }
    },

    showRecovery(tab = 'request') {
        document.getElementById('unified-login-form').style.display = 'none';
        document.getElementById('recovery-form').style.display = '';
        this.switchRecoveryTab(tab);
    },

    switchRecoveryTab(tab) {
        document.getElementById('tab-rec-request').classList.toggle('active', tab === 'request');
        document.getElementById('tab-rec-verify').classList.toggle('active', tab === 'verify');
        document.getElementById('rec-request-panel').style.display = tab === 'request' ? '' : 'none';
        document.getElementById('rec-verify-panel').style.display = tab === 'verify' ? '' : 'none';
        if (tab === 'request') document.getElementById('rec-identifier')?.focus();
        else document.getElementById('rec-code')?.focus();
    },

    async handleLogin(e) {
        e.preventDefault();
        const identifier = document.getElementById('login-identifier').value.trim();
        const password = document.getElementById('login-password').value;
        const persist = document.getElementById('login-remember')?.checked !== false;
        const errorEl = document.getElementById('login-error');
        const btn = document.getElementById('login-submit-btn');
        errorEl.style.display = 'none';

        if (!identifier || !password) {
            errorEl.textContent = 'Ingresa tu número de cuenta y contraseña.';
            errorEl.style.display = '';
            return;
        }

        if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
        Session.setPersist(persist);

        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            try {
                const res = await ApiClient.login(identifier, password, persist);
                if (res.twofaRequired) {
                    this._pending2FA = { challenge: res.challenge, persist };
                    if (btn) { btn.disabled = false; btn.textContent = 'Iniciar Sesión'; }
                    this.show2FAForm();
                    return;
                }
                const { user } = res;
                Session.setRole(user.role);
                if (user.role === 'worker') {
                    Session.setWorker({
                        id: user.id,
                        workerId: user.workerId,
                        name: user.name,
                        clabe: user.clabe || '',
                        clabeBank: user.clabeBank || ''
                    });
                }
                App.onLogin(true);
            } catch (err) {
                errorEl.textContent = err.message || 'Número de cuenta o contraseña incorrectos.';
                errorEl.style.display = '';
                if (btn) { btn.disabled = false; btn.textContent = 'Iniciar Sesión'; }
            }
            return;
        }

        // Offline local fallback
        const upper = identifier.toUpperCase();
        if ((upper === 'ADMIN' || upper === 'ADMINISTRADOR') && password === '1234') {
            Session.setRole('admin');
            App.onLogin(true);
            return;
        }

        const worker = await WorkerDB.authenticate(identifier, password);
        if (!worker) {
            errorEl.textContent = 'Número de cuenta o contraseña incorrectos.';
            errorEl.style.display = '';
            if (btn) { btn.disabled = false; btn.textContent = 'Iniciar Sesión'; }
            return;
        }

        Session.setRole('worker');
        Session.setWorker({
            id: worker.id,
            workerId: worker.workerId,
            name: worker.name,
            clabe: worker.clabe || '',
            clabeBank: worker.clabeBank || ''
        });
        App.onLogin(true);
    },

    async handle2FA(e) {
        e.preventDefault();
        if (!this._pending2FA) { this.showLoginForm(); return; }
        const code = (document.getElementById('login-2fa-code')?.value || '').trim();
        const errEl = document.getElementById('login-2fa-error');
        const btn = document.getElementById('login-2fa-btn');
        if (errEl) errEl.style.display = 'none';
        if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
        try {
            const { user } = await ApiClient.verifyLogin2FA(this._pending2FA.challenge, code, this._pending2FA.persist);
            this._pending2FA = null;
            Session.setRole(user.role);
            App.onLogin(true);
        } catch (err) {
            if (errEl) {
                errEl.textContent = err.message || 'Código 2FA inválido.';
                errEl.style.display = '';
            }
            if (btn) { btn.disabled = false; btn.textContent = 'Verificar e Ingresar'; }
        }
    },

    async handleRecoveryRequest(e) {
        e.preventDefault();
        const msgEl = document.getElementById('rec-request-msg');
        const identifier = document.getElementById('rec-identifier').value.trim();
        const note = document.getElementById('rec-note').value.trim();

        if (!ApiClient.isEnabled()) {
            msgEl.className = 'login-error';
            msgEl.textContent = 'La recuperación por código requiere conexión con el servidor corporativo.';
            msgEl.style.display = '';
            return;
        }

        try {
            const res = await ApiClient.requestRecovery(identifier, note);
            msgEl.className = 'login-success';
            msgEl.textContent = res.message;
            msgEl.style.display = '';
            document.getElementById('rec-identifier').value = '';
            document.getElementById('rec-note').value = '';
        } catch (err) {
            msgEl.className = 'login-error';
            msgEl.textContent = err.message || 'No se pudo enviar la solicitud.';
            msgEl.style.display = '';
        }
    },

    async handleRecoveryVerify(e) {
        e.preventDefault();
        const msgEl = document.getElementById('rec-verify-msg');
        const code = document.getElementById('rec-code').value.trim();
        const newPass = document.getElementById('rec-new-pass').value;
        const confirmPass = document.getElementById('rec-confirm-pass').value;

        if (newPass !== confirmPass) {
            msgEl.className = 'login-error';
            msgEl.textContent = 'Las contraseñas no coinciden.';
            msgEl.style.display = '';
            return;
        }

        try {
            const res = await ApiClient.verifyRecovery(code, newPass);
            Session.setPersist(true);
            Session.setRole(res.user.role);
            Session.setWorker({
                id: res.user.id,
                workerId: res.user.workerId,
                name: res.user.name,
                clabe: res.user.clabe || '',
                clabeBank: res.user.clabeBank || ''
            });
            App.showToast(`Acceso recuperado · Tu cuenta es ${res.user.workerId}`, 'success');
            App.onLogin(true);
        } catch (err) {
            msgEl.className = 'login-error';
            msgEl.textContent = err.message || 'Código inválido o expirado.';
            msgEl.style.display = '';
        }
    }
};
