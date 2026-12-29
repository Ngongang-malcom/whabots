import http from 'node:http';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPhone(num = '') {
  const digits = String(num || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('237') && digits.length === 12) {
    return `+237 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  return `+${digits}`;
}

function formatUptime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}j ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function readFormBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 10_000) req.destroy();
    });
    req.on('end', () => resolve(new URLSearchParams(body)));
    req.on('error', () => resolve(new URLSearchParams()));
  });
}

function isValidAdminCode(raw = '') {
  const input = String(raw || '').trim();
  if (!input) return false;
  const upper = input.toUpperCase();
  const claimCode = (process.env.OWNER_CLAIM_CODE || 'YURI237').trim().toUpperCase();
  const dashboardPin = (process.env.DASHBOARD_PIN || '').trim().toUpperCase();
  if (claimCode && upper === claimCode) return true;
  if (dashboardPin && upper === dashboardPin) return true;

  const digits = input.replace(/\D/g, '');
  if (digits.length >= 9) {
    for (const ownerNum of config.ownerNumbers || []) {
      if (ownerNum && (digits === ownerNum || digits.endsWith(ownerNum) || ownerNum.endsWith(digits))) {
        return true;
      }
    }
  }
  return false;
}

export function startStatusServer(sessionManager) {
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health') {
      const devices = sessionManager.getSessionsStatus();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          botName: config.botName,
          storage: scoreRepository.getMode(),
          totalDevices: devices.length,
          connectedDevices: devices.filter((d) => d.connected).length,
        })
      );
      return;
    }

    if (urlPath === '/sessions/add' && req.method === 'POST') {
      const form = await readFormBody(req);
      if (!isValidAdminCode(form.get('adminCode'))) {
        res.writeHead(303, { Location: '/?auth=denied' });
        res.end();
        return;
      }
      const label = form.get('label') || '';
      const pairingPhone = form.get('pairingPhone') || '';
      try {
        await sessionManager.createSession({ label, pairingPhone });
      } catch (err) {
        console.error('Erreur ajout appareil :', err.message);
      }
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    const resetMatch = urlPath.match(/^\/sessions\/([^/]+)\/reset$/);
    if (resetMatch && req.method === 'POST') {
      const targetId = decodeURIComponent(resetMatch[1]);
      const dev = sessionManager.getSessionsStatus().find((d) => d.id === targetId);
      const form = await readFormBody(req);
      if (dev?.connected && !isValidAdminCode(form.get('adminCode'))) {
        res.writeHead(303, { Location: '/?auth=denied' });
        res.end();
        return;
      }
      await sessionManager.resetSession(targetId);
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    const deleteMatch = urlPath.match(/^\/sessions\/([^/]+)\/delete$/);
    if (deleteMatch && req.method === 'POST') {
      const form = await readFormBody(req);
      if (!isValidAdminCode(form.get('adminCode'))) {
        res.writeHead(303, { Location: '/?auth=denied' });
        res.end();
        return;
      }
      await sessionManager.deleteSession(decodeURIComponent(deleteMatch[1]));
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    if (urlPath === '/') {
      const authDenied = (req.url || '').includes('auth=denied');
      const devices = sessionManager.getSessionsStatus();
      const connectedCount = devices.filter((d) => d.connected).length;
      const anyWaiting = devices.some((d) => !d.connected && !d.qrPaused);
      const storageLabel = scoreRepository.getMode() === 'supabase' ? 'PostgreSQL' : 'Mémoire locale';
      const uptimeLabel = formatUptime(process.uptime());

      const rowsHtml = await Promise.all(
        devices.map(async (dev) => {
          const safeId = escapeHtml(dev.id);
          const actionPathReset = `/sessions/${encodeURIComponent(dev.id)}/reset`;
          const actionPathDelete = `/sessions/${encodeURIComponent(dev.id)}/delete`;
          const phoneFormatted = formatPhone(dev.phoneNumber);

          let dotClass = 'dot-amber';
          let statusText = 'Initialisation';
          let detailBlock = '';

          if (dev.connected) {
            dotClass = 'dot-green';
            statusText = 'Actif';
          } else if (dev.pairingCode) {
            dotClass = 'dot-amber';
            statusText = 'Code requis';
            detailBlock = `
              <div class="pairing-panel">
                <div class="pairing-meta">
                  <div class="panel-label">Code d'appairage</div>
                  <div class="pairing-code">${escapeHtml(dev.pairingCode)}</div>
                  <p class="help-text">Ouvrez WhatsApp sur le téléphone, allez dans Appareils connectés puis Connecter avec un numéro.</p>
                </div>
              </div>
            `;
          } else if (dev.qr) {
            dotClass = 'dot-amber';
            statusText = 'Attente de scan';
            const dataUrl = await QRCode.toDataURL(dev.qr, {
              width: 212,
              margin: 1,
              color: { dark: '#09090b', light: '#ffffff' },
            });
            detailBlock = `
              <div class="pairing-panel">
                <img src="${dataUrl}" alt="QR WhatsApp" class="qr-img" width="184" height="184" />
                <div class="pairing-steps">
                  <div class="panel-label">Connexion par QR</div>
                  <ol>
                    <li>Ouvrir WhatsApp sur le téléphone principal</li>
                    <li>Menu Appareils connectés &gt; Connecter un appareil</li>
                    <li>Pointer la caméra vers ce code</li>
                  </ol>
                </div>
              </div>
            `;
          } else if (dev.qrPaused) {
            dotClass = 'dot-muted';
            statusText = 'En veille';
            detailBlock = `
              <div class="pairing-panel compact">
                <p class="help-text">Génération du QR suspendue après expiration. Cliquez sur <strong>Générer un QR</strong> pour relancer l'appairage.</p>
              </div>
            `;
          }

          const resetBtnHtml = dev.connected
            ? `<button type="button" class="btn-ghost" data-modal-action="${actionPathReset}" data-modal-title="Réinitialiser ${escapeHtml(dev.label)}" data-modal-desc="La session WhatsApp actuelle sera déconnectée et un nouveau QR sera généré.">Réinitialiser</button>`
            : `<form method="POST" action="${actionPathReset}" class="inline-form"><button type="submit" class="btn-ghost">Générer un QR</button></form>`;

          return `
            <div class="session-item">
              <div class="session-row">
                <div class="session-main">
                  <span class="dot ${dotClass}"></span>
                  <div>
                    <div class="session-title">
                      <span class="session-name">${escapeHtml(dev.label)}</span>
                      ${phoneFormatted ? `<span class="mono-pill">${escapeHtml(phoneFormatted)}</span>` : ''}
                    </div>
                    <div class="session-sub">ID <span class="mono">${safeId}</span></div>
                  </div>
                </div>
                <div class="session-right">
                  <span class="status-text">${statusText}</span>
                  <div class="row-actions">
                    ${resetBtnHtml}
                    <button type="button" class="btn-ghost danger-text" data-modal-action="${actionPathDelete}" data-modal-title="Supprimer ${escapeHtml(dev.label)}" data-modal-desc="Cette action supprime la session et ses clés locales.">Supprimer</button>
                  </div>
                </div>
              </div>
              ${detailBlock}
            </div>
          `;
        })
      );

      const refreshMeta = anyWaiting ? '<meta http-equiv="refresh" content="6" />' : '';

      const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${refreshMeta}
  <title>${escapeHtml(config.botName)} · Console</title>
  <style>
    :root {
      --bg: #09090b;
      --surface: #111113;
      --surface-2: #18181b;
      --border: #232329;
      --border-strong: #32323a;
      --text: #f4f4f5;
      --muted: #a1a1aa;
      --subtle: #71717a;
      --green: #10b981;
      --amber: #f59e0b;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .shell {
      max-width: 780px;
      margin: 0 auto;
      padding: 40px 20px 64px;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 20px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 28px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: baseline;
      gap: 10px;
    }
    .brand h1 {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .brand span {
      color: var(--subtle);
      font-size: 13px;
    }
    .telemetry {
      display: flex;
      align-items: center;
      gap: 16px;
      font-size: 12px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .telemetry-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    .dot-green { background: var(--green); }
    .dot-amber { background: var(--amber); }
    .dot-muted { background: var(--subtle); }
    .alert {
      border: 1px solid rgba(239, 68, 68, 0.35);
      background: rgba(239, 68, 68, 0.08);
      color: #fca5a5;
      padding: 10px 14px;
      border-radius: 6px;
      font-size: 13px;
      margin-bottom: 20px;
    }
    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }
    .section-head h2 {
      margin: 0;
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
    }
    .count-label {
      font-size: 12px;
      color: var(--subtle);
      font-variant-numeric: tabular-nums;
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
      margin-bottom: 28px;
    }
    .session-item + .session-item {
      border-top: 1px solid var(--border);
    }
    .session-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 16px;
      gap: 16px;
      flex-wrap: wrap;
    }
    .session-main {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .session-title {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .session-name {
      font-weight: 500;
      color: var(--text);
    }
    .session-sub {
      font-size: 12px;
      color: var(--subtle);
      margin-top: 1px;
    }
    .mono, .mono-pill {
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
    }
    .mono-pill {
      font-size: 12px;
      color: var(--muted);
      background: var(--surface-2);
      border: 1px solid var(--border);
      padding: 1px 7px;
      border-radius: 4px;
    }
    .session-right {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .status-text {
      font-size: 12px;
      color: var(--muted);
    }
    .row-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .inline-form { margin: 0; }
    .btn-ghost {
      background: transparent;
      color: var(--muted);
      border: 1px solid var(--border);
      padding: 5px 10px;
      border-radius: 5px;
      font-size: 12px;
      font-family: inherit;
      cursor: pointer;
      transition: border-color 0.12s, color 0.12s, background 0.12s;
    }
    .btn-ghost:hover {
      color: var(--text);
      border-color: var(--border-strong);
      background: var(--surface-2);
    }
    .btn-ghost.danger-text:hover {
      color: #fca5a5;
      border-color: rgba(239, 68, 68, 0.45);
      background: rgba(239, 68, 68, 0.08);
    }
    .pairing-panel {
      border-top: 1px solid var(--border);
      background: #0c0c0e;
      padding: 18px 16px;
      display: flex;
      align-items: center;
      gap: 20px;
      flex-wrap: wrap;
    }
    .pairing-panel.compact {
      padding: 12px 16px;
    }
    .qr-img {
      background: #fff;
      padding: 8px;
      border-radius: 6px;
      display: block;
    }
    .panel-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--subtle);
      margin-bottom: 8px;
    }
    .pairing-steps ol {
      margin: 0;
      padding-left: 18px;
      color: var(--muted);
      font-size: 13px;
    }
    .pairing-steps li + li {
      margin-top: 4px;
    }
    .pairing-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 22px;
      font-weight: 600;
      letter-spacing: 0.14em;
      padding: 8px 12px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 6px;
      display: inline-block;
      margin-bottom: 8px;
    }
    .help-text {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
    }
    .empty-state {
      padding: 28px 16px;
      color: var(--subtle);
      font-size: 13px;
      text-align: center;
    }
    details.new-session {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
    }
    details.new-session summary {
      list-style: none;
      cursor: pointer;
      padding: 12px 16px;
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      display: flex;
      align-items: center;
      justify-content: space-between;
      user-select: none;
    }
    details.new-session summary::-webkit-details-marker { display: none; }
    details.new-session summary:hover { color: var(--text); }
    details.new-session[open] summary {
      border-bottom: 1px solid var(--border);
      color: var(--text);
    }
    .form-body {
      padding: 16px;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 14px;
    }
    .field label {
      display: block;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 5px;
    }
    .field input {
      width: 100%;
      padding: 8px 10px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 5px;
      color: var(--text);
      font-size: 13px;
      font-family: inherit;
      outline: none;
    }
    .field input:focus {
      border-color: var(--border-strong);
    }
    .form-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .form-note {
      font-size: 12px;
      color: var(--subtle);
    }
    .btn-solid {
      background: var(--text);
      color: var(--bg);
      border: 1px solid var(--text);
      padding: 7px 14px;
      border-radius: 5px;
      font-size: 13px;
      font-weight: 500;
      font-family: inherit;
      cursor: pointer;
    }
    .btn-solid:hover { opacity: 0.9; }
    dialog {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      padding: 20px;
      width: 100%;
      max-width: 380px;
    }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0.65);
    }
    dialog h3 {
      margin: 0 0 6px;
      font-size: 15px;
      font-weight: 600;
    }
    dialog p {
      margin: 0 0 14px;
      font-size: 13px;
      color: var(--muted);
    }
    .dialog-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <h1>${escapeHtml(config.botName)}</h1>
        <span>Passerelle WhatsApp</span>
      </div>
      <div class="telemetry">
        <span class="telemetry-item">
          <span class="dot ${connectedCount > 0 ? 'dot-green' : 'dot-muted'}"></span>
          ${connectedCount > 0 ? 'En ligne' : 'Hors ligne'}
        </span>
        <span>Uptime ${escapeHtml(uptimeLabel)}</span>
        <span>${escapeHtml(storageLabel)}</span>
      </div>
    </header>

    ${authDenied ? '<div class="alert">Code d&#39;accès refusé. Vérifiez votre code ou numéro administrateur.</div>' : ''}

    <div class="section-head">
      <h2>Sessions</h2>
      <span class="count-label">${connectedCount} active${connectedCount > 1 ? 's' : ''} / ${devices.length} configurée${devices.length > 1 ? 's' : ''}</span>
    </div>

    <div class="panel">
      ${rowsHtml.join('\n') || '<div class="empty-state">Aucune session enregistrée.</div>'}
    </div>

    <details class="new-session" ${devices.length === 0 ? 'open' : ''}>
      <summary>
        <span>Connecter un nouvel appareil</span>
        <span class="count-label">Max 5</span>
      </summary>
      <form method="POST" action="/sessions/add" class="form-body">
        <div class="form-grid">
          <div class="field">
            <label for="f-label">Nom</label>
            <input id="f-label" type="text" name="label" placeholder="Secondaire" autocomplete="off" />
          </div>
          <div class="field">
            <label for="f-phone">Téléphone (optionnel)</label>
            <input id="f-phone" type="text" name="pairingPhone" placeholder="2376XXXXXXXX" autocomplete="off" />
          </div>
          <div class="field">
            <label for="f-code">Code d'accès</label>
            <input id="f-code" type="password" name="adminCode" required autocomplete="current-password" />
          </div>
        </div>
        <div class="form-footer">
          <span class="form-note">Laissez le téléphone vide pour utiliser un code QR.</span>
          <button type="submit" class="btn-solid">Ajouter la session</button>
        </div>
      </form>
    </details>
  </div>

  <dialog id="confirm-dialog">
    <form method="POST" id="confirm-form">
      <h3 id="confirm-title">Confirmation</h3>
      <p id="confirm-desc"></p>
      <div class="field">
        <label for="confirm-code">Code d'accès administrateur</label>
        <input id="confirm-code" type="password" name="adminCode" required />
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn-ghost" id="confirm-cancel">Annuler</button>
        <button type="submit" class="btn-solid">Confirmer</button>
      </div>
    </form>
  </dialog>

  <script>
    (function () {
      const dlg = document.getElementById('confirm-dialog');
      const form = document.getElementById('confirm-form');
      const title = document.getElementById('confirm-title');
      const desc = document.getElementById('confirm-desc');
      const codeInput = document.getElementById('confirm-code');
      const cancelBtn = document.getElementById('confirm-cancel');

      document.querySelectorAll('[data-modal-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          form.action = btn.getAttribute('data-modal-action');
          title.textContent = btn.getAttribute('data-modal-title') || 'Confirmation';
          desc.textContent = btn.getAttribute('data-modal-desc') || '';
          codeInput.value = '';
          dlg.showModal();
          codeInput.focus();
        });
      });

      cancelBtn.addEventListener('click', () => dlg.close());
      dlg.addEventListener('click', (e) => {
        if (e.target === dlg) dlg.close();
      });
    })();
  </script>
</body>
</html>`;

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  const port = config.port;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Console web disponible sur http://0.0.0.0:${port}`);
  });

  return server;
}
