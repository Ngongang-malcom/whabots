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
  if (m > 0) return `${m} min`;
  return `${s} s`;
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
  const claimCode = (process.env.OWNER_CLAIM_CODE || '').trim().toUpperCase();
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
      const storageLabel = scoreRepository.getMode() === 'supabase' ? 'Supabase (PostgreSQL)' : 'Mémoire locale';
      const uptimeLabel = formatUptime(process.uptime());

      const cardsHtml = await Promise.all(
        devices.map(async (dev) => {
          const safeId = escapeHtml(dev.id);
          const actionPathReset = `/sessions/${encodeURIComponent(dev.id)}/reset`;
          const actionPathDelete = `/sessions/${encodeURIComponent(dev.id)}/delete`;
          const phoneFormatted = formatPhone(dev.phoneNumber);

          let pillClass = 'pill-wait';
          let statusLabel = 'Initialisation';
          let bodyBlock = '';

          if (dev.connected) {
            pillClass = 'pill-ok';
            statusLabel = 'Connecté';
            bodyBlock = `
              <p class="card-note">Session active. Envoyez <code>${escapeHtml(config.prefix)}aide</code> dans un groupe activé pour afficher les jeux.</p>
            `;
          } else if (dev.pairingCode) {
            pillClass = 'pill-wait';
            statusLabel = 'Code prêt';
            bodyBlock = `
              <div class="pair-box">
                <div class="pair-label">Code à 8 caractères</div>
                <div class="pair-code">${escapeHtml(dev.pairingCode)}</div>
                <p class="pair-help">Sur votre téléphone : <strong>WhatsApp → Appareils connectés → Connecter un appareil → Connecter avec le numéro de téléphone</strong>.</p>
              </div>
            `;
          } else if (dev.qr) {
            pillClass = 'pill-wait';
            statusLabel = 'Attente de scan';
            const dataUrl = await QRCode.toDataURL(dev.qr, {
              width: 220,
              margin: 1,
              color: { dark: '#09090b', light: '#ffffff' },
            });
            bodyBlock = `
              <div class="pair-box qr-layout">
                <img src="${dataUrl}" alt="QR WhatsApp" class="qr-img" width="180" height="180" />
                <div>
                  <div class="pair-label">Connexion par QR code</div>
                  <ol class="pair-steps">
                    <li>Ouvrez WhatsApp sur le téléphone</li>
                    <li>Appareils connectés &gt; Connecter un appareil</li>
                    <li>Scannez ce code avec la caméra</li>
                  </ol>
                </div>
              </div>
            `;
          } else if (dev.qrPaused) {
            pillClass = 'pill-muted';
            statusLabel = 'En veille';
            bodyBlock = `
              <p class="card-note">L’appairage est en pause après expiration. Cliquez sur <strong>Relancer l’appairage</strong> ci-dessous pour générer un nouveau code.</p>
            `;
          } else {
            bodyBlock = `
              <p class="card-note">Préparation de la connexion WhatsApp en cours…</p>
            `;
          }

          const resetBtnHtml = dev.connected
            ? `<button type="button" class="btn-secondary" data-modal-action="${actionPathReset}" data-modal-title="Réinitialiser ${escapeHtml(dev.label)}" data-modal-desc="La session WhatsApp actuelle sera déconnectée pour générer un nouveau code d’appairage.">Réinitialiser</button>`
            : `<form method="POST" action="${actionPathReset}" class="inline-form"><button type="submit" class="btn-secondary">Relancer l’appairage</button></form>`;

          return `
            <article class="device-card">
              <div class="device-head">
                <div>
                  <h3 class="device-name">${escapeHtml(dev.label)}</h3>
                  <div class="device-meta">
                    ${phoneFormatted ? `<span class="device-phone">${escapeHtml(phoneFormatted)}</span>` : '<span class="device-phone muted-text">Numéro non associé</span>'}
                    <span class="device-id">ID ${safeId}</span>
                  </div>
                </div>
                <span class="status-pill ${pillClass}">
                  <span class="dot"></span>
                  ${statusLabel}
                </span>
              </div>

              <div class="device-body">
                ${bodyBlock}
              </div>

              <div class="device-footer">
                ${resetBtnHtml}
                <button type="button" class="btn-danger-ghost" data-modal-action="${actionPathDelete}" data-modal-title="Supprimer ${escapeHtml(dev.label)}" data-modal-desc="Cette action supprime définitivement la session et ses clés locales.">Supprimer</button>
              </div>
            </article>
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
  <title>${escapeHtml(config.botName)} · WhaBots</title>
  <style>
    :root {
      --bg: #0b0d10;
      --surface: #13161b;
      --surface-elevated: #1a1e25;
      --border: #262b34;
      --border-strong: #373e4b;
      --text: #f3f4f6;
      --text-secondary: #c2c8d2;
      --text-muted: #9ca3af;
      --accent: #10b981;
      --accent-soft: rgba(16, 185, 129, 0.14);
      --amber: #f59e0b;
      --amber-soft: rgba(245, 158, 11, 0.14);
      --danger: #f87171;
      --danger-soft: rgba(248, 113, 113, 0.12);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      font-size: 15px;
      line-height: 1.55;
      -webkit-font-smoothing: antialiased;
    }
    .shell {
      max-width: 920px;
      margin: 0 auto;
      padding: 28px 20px 64px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 22px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 24px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .brand-mark {
      width: 42px;
      height: 42px;
      border-radius: 10px;
      background: var(--surface-elevated);
      border: 1px solid var(--border-strong);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .brand-title {
      margin: 0;
      font-size: 19px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--text);
    }
    .brand-sub {
      margin: 2px 0 0;
      font-size: 13.5px;
      color: var(--text-secondary);
    }
    .status-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 28px;
    }
    .stat-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 13px 16px;
    }
    .stat-label {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-muted);
      margin-bottom: 4px;
    }
    .stat-value {
      font-size: 15px;
      font-weight: 600;
      color: var(--text);
      display: flex;
      align-items: center;
      gap: 8px;
      font-variant-numeric: tabular-nums;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    .dot-ok { background: var(--accent); }
    .dot-off { background: var(--text-muted); }
    .alert {
      border: 1px solid rgba(248, 113, 113, 0.4);
      background: var(--danger-soft);
      color: #fecaca;
      padding: 12px 16px;
      border-radius: 8px;
      font-size: 14px;
      margin-bottom: 22px;
    }
    .section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
    }
    .section-title {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      color: var(--text);
    }
    .section-sub {
      font-size: 13px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .devices-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
      gap: 16px;
      margin-bottom: 28px;
    }
    .device-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .device-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 18px 12px;
      border-bottom: 1px solid var(--border);
    }
    .device-name {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
      color: var(--text);
    }
    .device-meta {
      margin-top: 4px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 13px;
    }
    .device-phone {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: var(--text-secondary);
      font-weight: 500;
    }
    .muted-text {
      font-family: inherit;
      color: var(--text-muted);
      font-weight: 400;
    }
    .device-id {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      color: var(--text-muted);
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .pill-ok { background: var(--accent-soft); color: #6ee7b7; }
    .pill-ok .dot { background: var(--accent); }
    .pill-wait { background: var(--amber-soft); color: #fcd34d; }
    .pill-wait .dot { background: var(--amber); }
    .pill-muted { background: var(--surface-elevated); color: var(--text-secondary); }
    .pill-muted .dot { background: var(--text-muted); }
    .device-body {
      padding: 16px 18px;
      flex: 1;
    }
    .card-note {
      margin: 0;
      font-size: 14px;
      color: var(--text-secondary);
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      padding: 1px 6px;
      border-radius: 4px;
      color: var(--text);
      font-size: 13px;
    }
    .pair-box {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px;
    }
    .qr-layout {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .qr-img {
      background: #ffffff;
      padding: 8px;
      border-radius: 8px;
      display: block;
    }
    .pair-label {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 8px;
    }
    .pair-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.16em;
      color: var(--text);
      background: var(--surface-elevated);
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      padding: 10px 14px;
      display: inline-block;
      margin-bottom: 10px;
    }
    .pair-help {
      margin: 0;
      font-size: 13.5px;
      color: var(--text-secondary);
    }
    .pair-steps {
      margin: 0;
      padding-left: 18px;
      color: var(--text-secondary);
      font-size: 13.5px;
    }
    .pair-steps li + li { margin-top: 4px; }
    .device-footer {
      padding: 12px 18px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .inline-form { margin: 0; }
    button {
      font-family: inherit;
      cursor: pointer;
    }
    .btn-secondary {
      background: var(--surface-elevated);
      color: var(--text);
      border: 1px solid var(--border-strong);
      padding: 8px 14px;
      min-height: 38px;
      border-radius: 7px;
      font-size: 13.5px;
      font-weight: 500;
    }
    .btn-secondary:hover { background: #232933; }
    .btn-danger-ghost {
      background: transparent;
      color: var(--text-muted);
      border: 1px solid transparent;
      padding: 8px 12px;
      min-height: 38px;
      border-radius: 7px;
      font-size: 13.5px;
      font-weight: 500;
    }
    .btn-danger-ghost:hover {
      color: var(--danger);
      background: var(--danger-soft);
      border-color: rgba(248, 113, 113, 0.35);
    }
    .connect-panel {
      background: var(--surface);
      border: 1px solid var(--border-strong);
      border-radius: 12px;
      padding: 20px;
    }
    .connect-header {
      margin-bottom: 16px;
    }
    .connect-header h2 {
      margin: 0 0 4px;
      font-size: 16px;
      font-weight: 600;
      color: var(--text);
    }
    .connect-header p {
      margin: 0;
      font-size: 14px;
      color: var(--text-secondary);
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 16px;
    }
    .field label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      color: var(--text-secondary);
      margin-bottom: 6px;
    }
    .field input {
      width: 100%;
      min-height: 42px;
      padding: 9px 12px;
      background: var(--bg);
      border: 1px solid var(--border-strong);
      border-radius: 7px;
      color: var(--text);
      font-size: 14px;
      font-family: inherit;
      outline: none;
    }
    .field input::placeholder { color: var(--text-muted); }
    .field input:focus { border-color: var(--accent); }
    .form-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .form-hint {
      font-size: 13px;
      color: var(--text-muted);
    }
    .btn-primary {
      background: var(--accent);
      color: #052e22;
      border: 1px solid var(--accent);
      padding: 10px 18px;
      min-height: 42px;
      border-radius: 7px;
      font-size: 14px;
      font-weight: 600;
    }
    .btn-primary:hover { filter: brightness(1.06); }
    .empty-card {
      background: var(--surface);
      border: 1px dashed var(--border-strong);
      border-radius: 12px;
      padding: 28px 20px;
      text-align: center;
      color: var(--text-secondary);
      margin-bottom: 24px;
    }
    dialog {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border-strong);
      border-radius: 12px;
      padding: 22px;
      width: calc(100% - 32px);
      max-width: 400px;
    }
    dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
    dialog h3 { margin: 0 0 6px; font-size: 16px; font-weight: 600; }
    dialog p { margin: 0 0 16px; font-size: 14px; color: var(--text-secondary); }
    .dialog-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 18px;
    }
    @media (max-width: 680px) {
      .shell { padding: 20px 14px 48px; }
      .status-strip { grid-template-columns: 1fr; }
      .form-grid { grid-template-columns: 1fr; }
      .devices-grid { grid-template-columns: 1fr; }
      .btn-primary { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="header">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" stroke="#10b981" stroke-width="1.8"/>
            <path d="M7.5 8.5L12 13.5L16.5 8.5" stroke="#f3f4f6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M12 13.5V17.2" stroke="#10b981" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </div>
        <div>
          <h1 class="brand-title">${escapeHtml(config.botName)} · WhaBots</h1>
          <p class="brand-sub">Console d’animation WhatsApp — 40 jeux de groupe</p>
        </div>
      </div>
    </header>

    <section class="status-strip" aria-label="État du service">
      <div class="stat-box">
        <div class="stat-label">Connexion WhatsApp</div>
        <div class="stat-value">
          <span class="dot ${connectedCount > 0 ? 'dot-ok' : 'dot-off'}"></span>
          ${connectedCount > 0 ? `${connectedCount} appareil${connectedCount > 1 ? 's' : ''} actif${connectedCount > 1 ? 's' : ''}` : 'Aucun appareil connecté'}
        </div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Durée de fonctionnement</div>
        <div class="stat-value">${escapeHtml(uptimeLabel)}</div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Stockage des données</div>
        <div class="stat-value">${escapeHtml(storageLabel)}</div>
      </div>
    </section>

    ${authDenied ? '<div class="alert">Code d’accès refusé. Vérifiez votre code ou numéro administrateur.</div>' : ''}

    <div class="section-head">
      <h2 class="section-title">Appareils enregistrés</h2>
      <span class="section-sub">${devices.length} / 5 maximum</span>
    </div>

    ${
      devices.length > 0
        ? `<div class="devices-grid">${cardsHtml.join('\n')}</div>`
        : '<div class="empty-card">Aucun appareil configuré pour le moment. Utilisez le formulaire ci-dessous pour connecter votre WhatsApp.</div>'
    }

    <section class="connect-panel" aria-labelledby="connect-title">
      <div class="connect-header">
        <h2 id="connect-title">Connecter un nouvel appareil</h2>
        <p>Indiquez votre numéro WhatsApp pour recevoir un <strong>code à 8 chiffres</strong> utilisable sur un seul téléphone, ou laissez le champ vide pour générer un <strong>QR code</strong>.</p>
      </div>
      <form method="POST" action="/sessions/add">
        <div class="form-grid">
          <div class="field">
            <label for="f-label">Nom de l’appareil</label>
            <input id="f-label" type="text" name="label" placeholder="Ex : Appareil 1" autocomplete="off" />
          </div>
          <div class="field">
            <label for="f-phone">Téléphone (code à 8 chiffres)</label>
            <input id="f-phone" type="text" name="pairingPhone" placeholder="2376XXXXXXXX" autocomplete="off" />
          </div>
          <div class="field">
            <label for="f-code">Code d’accès admin</label>
            <input id="f-code" type="password" name="adminCode" placeholder="Code ou numéro admin" required autocomplete="current-password" />
          </div>
        </div>
        <div class="form-actions">
          <span class="form-hint">Format international sans <code>+</code> (ex. <code>237652624051</code>).</span>
          <button type="submit" class="btn-primary">Connecter l’appareil</button>
        </div>
      </form>
    </section>
  </div>

  <dialog id="confirm-dialog">
    <form method="POST" id="confirm-form">
      <h3 id="confirm-title">Confirmation</h3>
      <p id="confirm-desc"></p>
      <div class="field">
        <label for="confirm-code">Code d’accès administrateur</label>
        <input id="confirm-code" type="password" name="adminCode" required />
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn-secondary" id="confirm-cancel">Annuler</button>
        <button type="submit" class="btn-primary">Confirmer</button>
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
