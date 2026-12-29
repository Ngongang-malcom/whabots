import http from 'node:http';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';
import { GAME_RULES } from '../data/rules.js';
import { GAME_CATEGORIES, GAMES_CATALOG } from './gamesCatalog.js';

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

function formatRelativeTime(ts) {
  if (!ts) return 'Aucun';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'à l’instant';
  if (diffSec < 60) return `il y a ${diffSec} s`;
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return remM > 0 ? `il y a ${h}h ${remM}m` : `il y a ${h}h`;
  const d = Math.floor(h / 24);
  return `il y a ${d}j`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `il y a ${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return remM > 0 ? `il y a ${h}h ${remM}m` : `il y a ${h}h`;
  const d = Math.floor(h / 24);
  return `il y a ${d}j`;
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
      const connectedDevices = devices.filter((d) => d.connected);
      const connectedCount = connectedDevices.length;
      const anyWaiting = devices.some((d) => !d.connected && !d.qrPaused);
      const storageLabel = scoreRepository.getMode() === 'supabase' ? 'Supabase (PostgreSQL)' : 'Mémoire locale';
      const serverStartedLabel = formatDuration(process.uptime());

      const latestRxAt = Math.max(0, ...devices.map((d) => d.lastRxAt || 0));
      const latestTxAt = Math.max(0, ...devices.map((d) => d.lastTxAt || 0));
      const hasTxError = connectedDevices.some(
        (d) => d.lastTxErrAt && (!d.lastTxAt || d.lastTxErrAt > d.lastTxAt)
      );

      let globalHealthText = 'Hors ligne';
      let globalTone = 'muted';
      if (connectedCount > 0) {
        if (hasTxError) {
          globalHealthText = 'Connecté · Erreur d’envoi';
          globalTone = 'err';
        } else if (latestTxAt > 0) {
          globalHealthText = 'Connecté · Répond';
          globalTone = 'ok';
        } else if (latestRxAt > 0) {
          globalHealthText = 'Connecté · Reçoit sans réponse';
          globalTone = 'wait';
        } else {
          globalHealthText = 'Connecté · En attente';
          globalTone = 'wait';
        }
      }

      const cardsHtml = await Promise.all(
        devices.map(async (dev) => {
          const safeId = escapeHtml(dev.id);
          const actionPathReset = `/sessions/${encodeURIComponent(dev.id)}/reset`;
          const actionPathDelete = `/sessions/${encodeURIComponent(dev.id)}/delete`;
          const phoneFormatted = formatPhone(dev.phoneNumber);

          let tone = 'wait';
          let statusLabel = 'Initialisation';
          let bodyBlock = '';

          if (dev.connected) {
            const devHasErr = dev.lastTxErrAt && (!dev.lastTxAt || dev.lastTxErrAt > dev.lastTxAt);
            if (devHasErr) {
              tone = 'err';
              statusLabel = 'Erreur d’envoi';
            } else if (dev.lastTxAt) {
              tone = 'ok';
              statusLabel = 'Répond';
            } else {
              tone = 'wait';
              statusLabel = 'Connecté · En attente';
            }

            const rxText = dev.lastRxAt ? formatRelativeTime(dev.lastRxAt) : 'Aucun depuis le démarrage';
            const txText = dev.lastTxAt ? formatRelativeTime(dev.lastTxAt) : 'Aucune depuis le démarrage';

            bodyBlock = `
              <div class="grouped-inset">
                <div class="inset-row">
                  <span class="inset-key">Dernier message reçu</span>
                  <span class="inset-val">${escapeHtml(rxText)}</span>
                </div>
                <div class="inset-row">
                  <span class="inset-key">Dernière réponse envoyée</span>
                  <span class="inset-val">${escapeHtml(txText)}</span>
                </div>
              </div>
              ${
                devHasErr && dev.lastTxErrMsg
                  ? `<p class="footnote err-text">Dernière erreur : ${escapeHtml(dev.lastTxErrMsg)}</p>`
                  : `<p class="footnote">Envoyez <code>${escapeHtml(config.prefix)}aide</code> ou commencez par <code>${escapeHtml(config.botName)}</code>.</p>`
              }
            `;
          } else if (dev.pairingCode) {
            tone = 'wait';
            statusLabel = 'Code prêt';
            bodyBlock = `
              <div class="grouped-inset pair-pad">
                <div class="caption-upper">Code d’appairage à 8 chiffres</div>
                <div class="pair-code">${escapeHtml(dev.pairingCode)}</div>
                <p class="footnote">WhatsApp → Appareils connectés → Connecter un appareil → Connecter avec le numéro de téléphone.</p>
              </div>
            `;
          } else if (dev.qr) {
            tone = 'wait';
            statusLabel = 'Attente de scan';
            const dataUrl = await QRCode.toDataURL(dev.qr, {
              width: 220,
              margin: 1,
              color: { dark: '#000000', light: '#ffffff' },
            });
            bodyBlock = `
              <div class="grouped-inset pair-pad qr-wrap">
                <img src="${dataUrl}" alt="Code QR WhatsApp" class="qr-img" width="176" height="176" />
                <div>
                  <div class="caption-upper">Connexion par QR</div>
                  <ol class="qr-steps">
                    <li>Ouvrir WhatsApp sur le téléphone</li>
                    <li>Appareils connectés &gt; Connecter un appareil</li>
                    <li>Pointer la caméra vers ce code</li>
                  </ol>
                </div>
              </div>
            `;
          } else if (dev.qrPaused) {
            tone = 'muted';
            statusLabel = 'En veille';
            bodyBlock = `
              <p class="footnote">Appairage en pause après expiration. Touchez <strong>Relancer l’appairage</strong> pour générer un nouveau code.</p>
            `;
          } else {
            bodyBlock = `
              <p class="footnote">Préparation de la connexion WhatsApp…</p>
            `;
          }

          const resetBtnHtml = dev.connected
            ? `<button type="button" class="btn btn-tinted" data-modal-action="${actionPathReset}" data-modal-title="Réinitialiser ${escapeHtml(dev.label)}" data-modal-desc="La session WhatsApp actuelle sera déconnectée pour générer un nouveau code d’appairage.">Réinitialiser</button>`
            : `<form method="POST" action="${actionPathReset}" class="inline-form"><button type="submit" class="btn btn-tinted">Relancer l’appairage</button></form>`;

          return `
            <article class="card">
              <div class="card-head">
                <div>
                  <h3 class="card-title">${escapeHtml(dev.label)}</h3>
                  <p class="card-sub ${phoneFormatted ? 'mono' : ''}">${phoneFormatted ? escapeHtml(phoneFormatted) : 'Numéro non associé'}</p>
                </div>
                <span class="status-badge tone-${tone}">
                  <span class="status-dot" aria-hidden="true"></span>
                  ${statusLabel}
                </span>
              </div>

              <div class="card-body">
                ${bodyBlock}
              </div>

              <div class="card-foot">
                <div class="card-actions">
                  ${resetBtnHtml}
                  <button type="button" class="btn btn-plain-danger" data-modal-action="${actionPathDelete}" data-modal-title="Supprimer ${escapeHtml(dev.label)}" data-modal-desc="Cette action supprime définitivement la session et ses clés locales.">Supprimer</button>
                </div>
                <button type="button" class="id-chip" data-copy-id="${safeId}" aria-label="Copier l’identifiant ${safeId}" title="Copier l’identifiant">${safeId}</button>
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
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  ${refreshMeta}
  <title>${escapeHtml(config.botName)} · WhaBots</title>
  <style>
    :root {
      color-scheme: light dark;
      --accent: #007aff;
      --accent-fill: #0071ec;
      --accent-text: #0062ce;
      --red-fill: #de332a;
      --red: #ff3b30;
      --orange: #ff9500;
      --green: #34c759;
      --gray: #8e8e93;
      --label: #000000;
      --label-2: rgba(60, 60, 67, 0.73);
      --placeholder: rgba(60, 60, 67, 0.76);
      --separator: rgba(60, 60, 67, 0.29);
      --bg: #ffffff;
      --bg-grouped: #f2f2f7;
      --bg-cell: #ffffff;
      --bg-elevated: #f2f2f7;
      --fill: rgba(120, 120, 128, 0.2);
      --fill-2: rgba(120, 120, 128, 0.12);
      --glass-bg: rgba(255, 255, 255, 0.65);
      --glass-border: rgba(60, 60, 67, 0.16);
      --glass-highlight: rgba(255, 255, 255, 0.75);
      --badge-ok-bg: rgba(52, 199, 89, 0.15);
      --badge-ok-fg: #006b24;
      --badge-wait-bg: rgba(255, 149, 0, 0.16);
      --badge-wait-fg: #8f4e00;
      --badge-err-bg: rgba(222, 51, 42, 0.14);
      --badge-err-fg: #b41e16;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --accent: #0a84ff;
        --accent-fill: #0974df;
        --accent-text: #3f9eff;
        --red-fill: #d83b31;
        --red: #ff453a;
        --orange: #ff9f0a;
        --green: #30d158;
        --label: #ffffff;
        --label-2: rgba(235, 235, 245, 0.68);
        --placeholder: rgba(235, 235, 245, 0.6);
        --separator: rgba(84, 84, 88, 0.6);
        --bg: #000000;
        --bg-grouped: #000000;
        --bg-cell: #1c1c1e;
        --bg-elevated: #2c2c2e;
        --fill: rgba(120, 120, 128, 0.36);
        --fill-2: rgba(120, 120, 128, 0.24);
        --glass-bg: rgba(28, 28, 30, 0.62);
        --glass-border: rgba(255, 255, 255, 0.14);
        --glass-highlight: rgba(255, 255, 255, 0.12);
        --badge-ok-bg: rgba(48, 209, 88, 0.18);
        --badge-ok-fg: #5ce07d;
        --badge-wait-bg: rgba(255, 159, 10, 0.18);
        --badge-wait-fg: #ffb340;
        --badge-err-bg: rgba(255, 69, 58, 0.18);
        --badge-err-fg: #ff7b72;
      }
    }

    @media (prefers-contrast: more) {
      :root {
        --label-2: rgba(60, 60, 67, 0.85);
        --separator: rgba(60, 60, 67, 0.7);
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --label-2: rgba(235, 235, 245, 0.85);
          --separator: rgba(235, 235, 245, 0.5);
        }
      }
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg-grouped);
      color: var(--label);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 1.0625rem;
      line-height: 1.38;
      -webkit-font-smoothing: antialiased;
    }

    /* Couche navigation : Liquid Glass uniquement sur la barre supérieure */
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--glass-bg);
      -webkit-backdrop-filter: blur(24px) saturate(180%);
      backdrop-filter: blur(24px) saturate(180%);
      border-bottom: 0.5px solid var(--glass-border);
      box-shadow: inset 0 1px 0 var(--glass-highlight), 0 1px 2px rgba(0, 0, 0, 0.06);
      padding: max(10px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 10px max(16px, env(safe-area-inset-left));
    }
    @media (prefers-reduced-transparency: reduce) {
      .toolbar {
        background: var(--bg-elevated);
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
      }
    }
    .toolbar-inner {
      max-width: 780px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 44px;
      flex-wrap: wrap;
    }
    .nav-segment {
      display: inline-flex;
      background: var(--fill-2);
      padding: 2px;
      border-radius: 10px;
      gap: 2px;
    }
    .nav-seg-item {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      min-width: 44px;
      padding: 0 14px;
      border-radius: 8px;
      font-size: 0.9375rem;
      font-weight: 500;
      color: var(--label);
      text-decoration: none;
    }
    .nav-seg-item.is-active {
      background: var(--bg-cell);
      font-weight: 600;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    }
    @media (prefers-color-scheme: dark) {
      .nav-seg-item.is-active {
        background: #636366;
      }
    }
    .nav-seg-item:focus-visible {
      outline: 3px solid var(--accent);
      outline-offset: 2px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: var(--accent-fill);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .brand-name {
      margin: 0;
      font-size: 1.0625rem;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .toolbar-meta {
      font-size: 0.8125rem;
      color: var(--label-2);
      text-align: right;
    }

    /* Couche contenu : matériaux standards, jamais de verre */
    .content {
      max-width: 780px;
      margin: 0 auto;
      padding: 24px max(16px, env(safe-area-inset-right)) max(56px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
    }
    .page-header {
      margin-bottom: 20px;
    }
    .page-title {
      margin: 0 0 4px;
      font-size: 1.75rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.21;
    }
    .page-subtitle {
      margin: 0;
      font-size: 0.9375rem;
      color: var(--label-2);
    }

    .list-header {
      padding: 8px 16px;
      font-size: 0.8125rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--label-2);
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }

    .grouped-list {
      background: var(--bg-cell);
      border-radius: 22px;
      overflow: hidden;
      margin-bottom: 24px;
    }
    .list-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 44px;
      padding: 12px 16px;
      position: relative;
    }
    .list-row + .list-row::before {
      content: "";
      position: absolute;
      top: 0;
      left: 16px;
      right: 0;
      height: 0.5px;
      background: var(--separator);
    }
    .row-label {
      font-size: 1rem;
      color: var(--label);
    }
    .row-value {
      font-size: 0.9375rem;
      color: var(--label-2);
      font-variant-numeric: tabular-nums;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      text-align: right;
    }

    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    .tone-ok .status-dot, .dot-ok { background: var(--green); }
    .tone-wait .status-dot, .dot-wait { background: var(--orange); }
    .tone-err .status-dot, .dot-err { background: var(--red); }
    .tone-muted .status-dot, .dot-muted { background: var(--gray); }

    .alert-banner {
      background: var(--badge-err-bg);
      color: var(--badge-err-fg);
      border-radius: 14px;
      padding: 12px 16px;
      font-size: 0.9375rem;
      font-weight: 500;
      margin-bottom: 20px;
    }

    .cards-stack {
      display: grid;
      gap: 16px;
      margin-bottom: 28px;
    }
    .card {
      background: var(--bg-cell);
      border-radius: 22px;
      padding: 16px;
    }
    .card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
    }
    .card-title {
      margin: 0;
      font-size: 1.0625rem;
      font-weight: 600;
      line-height: 1.3;
    }
    .card-sub {
      margin: 2px 0 0;
      font-size: 0.875rem;
      color: var(--label-2);
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 0.8125rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .tone-ok { background: var(--badge-ok-bg); color: var(--badge-ok-fg); }
    .tone-wait { background: var(--badge-wait-bg); color: var(--badge-wait-fg); }
    .tone-err { background: var(--badge-err-bg); color: var(--badge-err-fg); }
    .tone-muted { background: var(--fill-2); color: var(--label-2); }

    .grouped-inset {
      background: var(--bg-grouped);
      border-radius: 14px;
      overflow: hidden;
      margin-bottom: 10px;
    }
    .inset-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 44px;
      padding: 10px 14px;
      position: relative;
      font-size: 0.9375rem;
    }
    .inset-row + .inset-row::before {
      content: "";
      position: absolute;
      top: 0;
      left: 14px;
      right: 0;
      height: 0.5px;
      background: var(--separator);
    }
    .inset-key { color: var(--label-2); }
    .inset-val {
      color: var(--label);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }

    .pair-pad { padding: 14px; }
    .caption-upper {
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--label-2);
      margin-bottom: 8px;
    }
    .pair-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: 0.16em;
      background: var(--bg-cell);
      border-radius: 10px;
      padding: 10px 14px;
      display: inline-block;
      margin-bottom: 10px;
    }
    .qr-wrap {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .qr-img {
      background: #ffffff;
      padding: 8px;
      border-radius: 12px;
      display: block;
    }
    .qr-steps {
      margin: 0;
      padding-left: 18px;
      font-size: 0.875rem;
      color: var(--label-2);
    }
    .qr-steps li + li { margin-top: 4px; }

    .footnote {
      margin: 0;
      font-size: 0.8125rem;
      color: var(--label-2);
      line-height: 1.38;
    }
    .err-text { color: var(--badge-err-fg); }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: var(--fill-2);
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 0.8125rem;
    }

    .card-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 14px;
      padding-top: 12px;
      border-top: 0.5px solid var(--separator);
      flex-wrap: wrap;
    }
    .card-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .inline-form { margin: 0; }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      min-width: 44px;
      padding: 0 20px;
      border-radius: 14px;
      border: none;
      font-family: inherit;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      transition: transform 0.15s ease, opacity 0.15s ease;
    }
    .btn:active {
      transform: scale(0.97);
      opacity: 0.85;
    }
    @media (prefers-reduced-motion: reduce) {
      .btn { transition: none; }
      .btn:active { transform: none; }
    }
    .btn-prominent {
      background: var(--accent-fill);
      color: #ffffff;
    }
    .btn-tinted {
      background: var(--fill-2);
      color: var(--accent-text);
    }
    .btn-plain-danger {
      background: transparent;
      color: var(--red-fill);
      padding: 0 12px;
      font-weight: 500;
    }
    .btn-destructive {
      background: var(--red-fill);
      color: #ffffff;
    }
    .btn:focus-visible, input:focus-visible, .id-chip:focus-visible {
      outline: 3px solid var(--accent);
      outline-offset: 2px;
    }

    .id-chip {
      min-height: 36px;
      padding: 4px 10px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: var(--label-2);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.75rem;
      cursor: pointer;
    }
    .id-chip:hover { background: var(--fill-2); }

    .form-card {
      background: var(--bg-cell);
      border-radius: 22px;
      padding: 20px 16px;
    }
    .form-intro {
      margin: 0 0 16px;
      font-size: 0.9375rem;
      color: var(--label-2);
    }
    .fields-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .field label {
      display: block;
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--label-2);
      margin-bottom: 6px;
      padding-left: 4px;
    }
    .field input {
      width: 100%;
      min-height: 44px;
      padding: 10px 14px;
      border-radius: 14px;
      border: none;
      background: var(--fill-2);
      color: var(--label);
      font-family: inherit;
      font-size: 1rem;
      line-height: 1.2;
    }
    .field input::placeholder { color: var(--placeholder); }
    .form-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    dialog {
      border: none;
      border-radius: 22px;
      background: var(--bg-cell);
      color: var(--label);
      padding: 20px;
      width: calc(100% - 32px);
      max-width: 390px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28);
    }
    dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
    dialog h3 {
      margin: 0 0 6px;
      font-size: 1.0625rem;
      font-weight: 600;
    }
    dialog p {
      margin: 0 0 16px;
      font-size: 0.9375rem;
      color: var(--label-2);
    }
    .dialog-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 18px;
    }

    @media (max-width: 720px) {
      .fields-grid { grid-template-columns: 1fr; }
      .btn-prominent { width: 100%; }
    }
  </style>
</head>
<body>
  <header class="toolbar">
    <div class="toolbar-inner">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M5 6.5C5 5.12 6.12 4 7.5 4H16.5C17.88 4 19 5.12 19 6.5V14.5C19 15.88 17.88 17 16.5 17H10.2L6.2 20V17H7.5C6.12 17 5 15.88 5 14.5V6.5Z" stroke="#ffffff" stroke-width="1.9" stroke-linejoin="round"/>
            <path d="M9 8.5L12 11.7L15 8.5M12 11.7V14.2" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <span class="brand-name">${escapeHtml(config.botName)} · WhaBots</span>
      </div>
      <nav class="nav-segment" aria-label="Navigation principale">
        <a href="/" class="nav-seg-item is-active" aria-current="page">Console</a>
        <a href="/jeux" class="nav-seg-item">40 Jeux</a>
      </nav>
      <span class="toolbar-meta">Stockage : ${escapeHtml(storageLabel)}</span>
    </div>
  </header>

  <main class="content">
    <div class="page-header">
      <h1 class="page-title">Console ${escapeHtml(config.botName)}</h1>
      <p class="page-subtitle">Animation WhatsApp et 40 jeux de groupe</p>
    </div>

    ${authDenied ? '<div class="alert-banner" role="alert">Code d’accès refusé. Vérifiez votre code ou numéro administrateur.</div>' : ''}

    <div class="list-header">
      <span>Santé du service</span>
    </div>
    <section class="grouped-list" aria-label="État du service">
      <div class="list-row">
        <span class="row-label">État de ${escapeHtml(config.botName)}</span>
        <span class="row-value">
          <span class="status-dot dot-${globalTone}" aria-hidden="true"></span>
          ${escapeHtml(globalHealthText)}
        </span>
      </div>
      <div class="list-row">
        <span class="row-label">Dernière réponse envoyée</span>
        <span class="row-value">${escapeHtml(latestTxAt ? formatRelativeTime(latestTxAt) : 'Aucune depuis le démarrage')}</span>
      </div>
      <div class="list-row">
        <span class="row-label">Serveur démarré</span>
        <span class="row-value">${escapeHtml(serverStartedLabel)}</span>
      </div>
    </section>

    <div class="list-header">
      <span>Appareils enregistrés</span>
      <span>${devices.length} / 5</span>
    </div>
    ${
      devices.length > 0
        ? `<section class="cards-stack" aria-label="Appareils">${cardsHtml.join('\n')}</section>`
        : '<div class="card"><p class="footnote">Aucun appareil configuré. Utilisez le formulaire ci-dessous pour connecter votre WhatsApp.</p></div>'
    }

    <div class="list-header">
      <span>Connecter un nouvel appareil</span>
    </div>
    <section class="form-card" aria-label="Connecter un nouvel appareil">
      <p class="form-intro">Saisissez votre numéro WhatsApp pour recevoir un <strong>code d’appairage à 8 chiffres</strong> sur un seul téléphone, ou laissez le champ vide pour générer un <strong>QR code</strong>.</p>
      <form method="POST" action="/sessions/add">
        <div class="fields-grid">
          <div class="field">
            <label for="f-label">Nom de l’appareil</label>
            <input id="f-label" type="text" name="label" placeholder="Ex : Appareil 1" autocomplete="off" />
          </div>
          <div class="field">
            <label for="f-phone">Numéro WhatsApp (optionnel)</label>
            <input id="f-phone" type="text" name="pairingPhone" placeholder="2376XXXXXXXX" autocomplete="off" />
          </div>
          <div class="field">
            <label for="f-code">Code d’accès admin</label>
            <input id="f-code" type="password" name="adminCode" placeholder="Code ou numéro admin" required autocomplete="current-password" />
          </div>
        </div>
        <div class="form-footer">
          <span class="footnote">Ce numéro sert à obtenir le code d’appairage (format international sans <code>+</code>).</span>
          <button type="submit" class="btn btn-prominent">Connecter l’appareil</button>
        </div>
      </form>
    </section>
  </main>

  <dialog id="confirm-dialog">
    <form method="POST" id="confirm-form">
      <h3 id="confirm-title">Confirmation</h3>
      <p id="confirm-desc"></p>
      <div class="field">
        <label for="confirm-code">Code d’accès administrateur</label>
        <input id="confirm-code" type="password" name="adminCode" required />
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn btn-tinted" id="confirm-cancel">Annuler</button>
        <button type="submit" class="btn btn-prominent">Confirmer</button>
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

      document.querySelectorAll('[data-copy-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const val = btn.getAttribute('data-copy-id') || '';
          if (!val) return;
          try {
            await navigator.clipboard.writeText(val);
            const prev = btn.textContent;
            btn.textContent = 'Copié';
            setTimeout(() => { btn.textContent = prev; }, 1400);
          } catch {}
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

    if (urlPath === '/jeux') {
      const prefix = escapeHtml(config.prefix);
      const categorySectionsHtml = GAME_CATEGORIES.filter((c) => c.id !== 'all')
        .map((cat) => {
          const items = GAMES_CATALOG.filter((g) => g.category === cat.id);
          const rows = items
            .map((g) => {
              const ruleEntry = GAME_RULES[g.ruleKey];
              const rulesJson = escapeHtml(
                JSON.stringify({
                  title: ruleEntry?.title || g.name,
                  cmd: `${config.prefix}${g.cmd}`,
                  shortcut: `${config.prefix}${g.num}`,
                  rules: ruleEntry?.rules || [g.desc],
                })
              );
              return `
                <div class="game-row" data-cat="${escapeHtml(g.category)}" data-search="${escapeHtml((g.name + ' ' + g.cmd + ' ' + g.desc + ' ' + g.num).toLowerCase())}">
                  <div class="game-main">
                    <span class="game-num">${g.num}</span>
                    <div class="game-text">
                      <div class="game-title">${escapeHtml(g.name)}</div>
                      <div class="game-desc">${escapeHtml(g.desc)}</div>
                    </div>
                  </div>
                  <div class="game-actions">
                    <button type="button" class="cmd-chip" data-copy-cmd="${prefix}${escapeHtml(g.cmd)}" title="Copier la commande">${prefix}${escapeHtml(g.cmd)}</button>
                    <button type="button" class="btn btn-tinted btn-compact" data-rule='${rulesJson}'>Règles</button>
                  </div>
                </div>
              `;
            })
            .join('\n');

          return `
            <section class="cat-section" data-cat-section="${escapeHtml(cat.id)}">
              <div class="list-header">
                <span>${escapeHtml(cat.label)}</span>
                <span>${items.length}</span>
              </div>
              <div class="grouped-list">
                ${rows}
              </div>
            </section>
          `;
        })
        .join('\n');

      const segButtonsHtml = GAME_CATEGORIES.map(
        (c, idx) =>
          `<button type="button" class="seg-btn ${idx === 0 ? 'is-selected' : ''}" data-filter-cat="${escapeHtml(c.id)}" aria-pressed="${idx === 0 ? 'true' : 'false'}">${escapeHtml(c.label)} (${c.count})</button>`
      ).join('');

      const gamesHtml = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>40 Jeux · ${escapeHtml(config.botName)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --accent: #007aff;
      --accent-fill: #0071ec;
      --accent-text: #0062ce;
      --label: #000000;
      --label-2: rgba(60, 60, 67, 0.73);
      --placeholder: rgba(60, 60, 67, 0.76);
      --separator: rgba(60, 60, 67, 0.29);
      --bg-grouped: #f2f2f7;
      --bg-cell: #ffffff;
      --bg-elevated: #f2f2f7;
      --fill-2: rgba(120, 120, 128, 0.12);
      --segment-track: rgba(118, 118, 128, 0.12);
      --segment-selected: #ffffff;
      --glass-bg: rgba(255, 255, 255, 0.65);
      --glass-border: rgba(60, 60, 67, 0.16);
      --glass-highlight: rgba(255, 255, 255, 0.75);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --accent: #0a84ff;
        --accent-fill: #0974df;
        --accent-text: #3f9eff;
        --label: #ffffff;
        --label-2: rgba(235, 235, 245, 0.68);
        --placeholder: rgba(235, 235, 245, 0.6);
        --separator: rgba(84, 84, 88, 0.6);
        --bg-grouped: #000000;
        --bg-cell: #1c1c1e;
        --bg-elevated: #2c2c2e;
        --fill-2: rgba(120, 120, 128, 0.24);
        --segment-track: rgba(118, 118, 128, 0.24);
        --segment-selected: #636366;
        --glass-bg: rgba(28, 28, 30, 0.62);
        --glass-border: rgba(255, 255, 255, 0.14);
        --glass-highlight: rgba(255, 255, 255, 0.12);
      }
    }
    @media (prefers-contrast: more) {
      :root {
        --label-2: rgba(60, 60, 67, 0.85);
        --separator: rgba(60, 60, 67, 0.7);
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --label-2: rgba(235, 235, 245, 0.85);
          --separator: rgba(235, 235, 245, 0.5);
        }
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg-grouped);
      color: var(--label);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 1.0625rem;
      line-height: 1.38;
      -webkit-font-smoothing: antialiased;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--glass-bg);
      -webkit-backdrop-filter: blur(24px) saturate(180%);
      backdrop-filter: blur(24px) saturate(180%);
      border-bottom: 0.5px solid var(--glass-border);
      box-shadow: inset 0 1px 0 var(--glass-highlight), 0 1px 2px rgba(0, 0, 0, 0.06);
      padding: max(10px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 10px max(16px, env(safe-area-inset-left));
    }
    @media (prefers-reduced-transparency: reduce) {
      .toolbar {
        background: var(--bg-elevated);
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
      }
    }
    .toolbar-inner {
      max-width: 780px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 44px;
      flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-icon {
      width: 36px; height: 36px; border-radius: 10px;
      background: var(--accent-fill); display: grid; place-items: center; flex-shrink: 0;
    }
    .brand-name { margin: 0; font-size: 1.0625rem; font-weight: 600; letter-spacing: -0.01em; }
    .nav-segment {
      display: inline-flex;
      background: var(--segment-track);
      padding: 2px;
      border-radius: 10px;
      gap: 2px;
    }
    .nav-seg-item {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      min-width: 44px;
      padding: 0 14px;
      border-radius: 8px;
      font-size: 0.9375rem;
      font-weight: 500;
      color: var(--label);
      text-decoration: none;
    }
    .nav-seg-item.is-active {
      background: var(--segment-selected);
      font-weight: 600;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    }
    .content {
      max-width: 780px;
      margin: 0 auto;
      padding: 24px max(16px, env(safe-area-inset-right)) max(56px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
    }
    .page-header { margin-bottom: 18px; }
    .page-title {
      margin: 0 0 4px;
      font-size: 1.75rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.21;
    }
    .page-subtitle { margin: 0; font-size: 0.9375rem; color: var(--label-2); }
    .controls-stack {
      display: grid;
      gap: 12px;
      margin-bottom: 20px;
    }
    .search-input {
      width: 100%;
      min-height: 44px;
      padding: 10px 16px;
      border-radius: 14px;
      border: none;
      background: var(--fill-2);
      color: var(--label);
      font-family: inherit;
      font-size: 1rem;
      line-height: 1.2;
    }
    .search-input::placeholder { color: var(--placeholder); }
    .seg-control {
      display: flex;
      background: var(--segment-track);
      padding: 2px;
      border-radius: 10px;
      gap: 2px;
      overflow-x: auto;
    }
    .seg-btn {
      flex: 1 0 auto;
      min-height: 36px;
      min-width: 44px;
      padding: 6px 12px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--label);
      font-family: inherit;
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .seg-btn.is-selected {
      background: var(--segment-selected);
      font-weight: 600;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    }
    .list-header {
      padding: 8px 16px;
      font-size: 0.8125rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--label-2);
      display: flex;
      justify-content: space-between;
    }
    .grouped-list {
      background: var(--bg-cell);
      border-radius: 22px;
      overflow: hidden;
      margin-bottom: 24px;
    }
    .game-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 58px;
      padding: 12px 16px;
      position: relative;
      flex-wrap: wrap;
    }
    .game-row + .game-row::before {
      content: "";
      position: absolute;
      top: 0;
      left: 56px;
      right: 0;
      height: 0.5px;
      background: var(--separator);
    }
    .game-main {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
      flex: 1 1 260px;
    }
    .game-num {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      background: var(--fill-2);
      color: var(--label-2);
      font-size: 0.8125rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .game-text { min-width: 0; }
    .game-title { font-size: 1rem; font-weight: 600; color: var(--label); }
    .game-desc { font-size: 0.875rem; color: var(--label-2); }
    .game-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .cmd-chip {
      min-height: 44px;
      padding: 0 12px;
      border-radius: 12px;
      border: none;
      background: var(--fill-2);
      color: var(--label);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.8125rem;
      cursor: pointer;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      min-width: 44px;
      padding: 0 16px;
      border-radius: 14px;
      border: none;
      font-family: inherit;
      font-size: 0.9375rem;
      font-weight: 600;
      cursor: pointer;
      transition: transform 0.15s ease, opacity 0.15s ease;
    }
    .btn:active { transform: scale(0.97); opacity: 0.85; }
    @media (prefers-reduced-motion: reduce) {
      .btn { transition: none; }
      .btn:active { transform: none; }
    }
    .btn-tinted { background: var(--fill-2); color: var(--accent-text); }
    .btn-prominent { background: var(--accent-fill); color: #ffffff; }
    .btn:focus-visible, .search-input:focus-visible, .seg-btn:focus-visible, .cmd-chip:focus-visible, .nav-seg-item:focus-visible {
      outline: 3px solid var(--accent);
      outline-offset: 2px;
    }
    .empty-msg {
      display: none;
      background: var(--bg-cell);
      border-radius: 22px;
      padding: 24px 16px;
      text-align: center;
      color: var(--label-2);
      font-size: 0.9375rem;
    }
    dialog {
      border: none;
      border-radius: 22px;
      background: var(--bg-cell);
      color: var(--label);
      padding: 20px;
      width: calc(100% - 32px);
      max-width: 440px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28);
    }
    dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
    dialog h3 { margin: 0 0 6px; font-size: 1.125rem; font-weight: 700; }
    .rule-cmds {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.8125rem;
      color: var(--accent-text);
      margin-bottom: 14px;
    }
    .rule-list {
      margin: 0 0 18px;
      padding-left: 18px;
      font-size: 0.9375rem;
      color: var(--label);
    }
    .rule-list li + li { margin-top: 6px; }
    .dialog-actions { display: flex; justify-content: flex-end; }
  </style>
</head>
<body>
  <header class="toolbar">
    <div class="toolbar-inner">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M5 6.5C5 5.12 6.12 4 7.5 4H16.5C17.88 4 19 5.12 19 6.5V14.5C19 15.88 17.88 17 16.5 17H10.2L6.2 20V17H7.5C6.12 17 5 15.88 5 14.5V6.5Z" stroke="#ffffff" stroke-width="1.9" stroke-linejoin="round"/>
            <path d="M9 8.5L12 11.7L15 8.5M12 11.7V14.2" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <span class="brand-name">${escapeHtml(config.botName)} · WhaBots</span>
      </div>
      <nav class="nav-segment" aria-label="Navigation principale">
        <a href="/" class="nav-seg-item">Console</a>
        <a href="/jeux" class="nav-seg-item is-active" aria-current="page">40 Jeux</a>
      </nav>
    </div>
  </header>

  <main class="content">
    <div class="page-header">
      <h1 class="page-title">Catalogue des 40 jeux</h1>
      <p class="page-subtitle">Touchez une commande pour la copier et l’envoyer dans un groupe WhatsApp.</p>
    </div>

    <div class="controls-stack">
      <input id="game-search" type="search" class="search-input" placeholder="Rechercher un jeu ou une commande…" aria-label="Rechercher un jeu" />
      <div class="seg-control" role="group" aria-label="Filtrer par catégorie">
        ${segButtonsHtml}
      </div>
    </div>

    ${categorySectionsHtml}
    <div id="empty-msg" class="empty-msg">Aucun jeu ne correspond à votre recherche.</div>
  </main>

  <dialog id="rule-dialog">
    <h3 id="rule-title">Règles</h3>
    <div id="rule-cmds" class="rule-cmds"></div>
    <ul id="rule-list" class="rule-list"></ul>
    <div class="dialog-actions">
      <button type="button" class="btn btn-prominent" id="rule-close">Fermer</button>
    </div>
  </dialog>

  <script>
    (function () {
      let activeCat = 'all';
      const searchInput = document.getElementById('game-search');
      const rows = [...document.querySelectorAll('.game-row')];
      const sections = [...document.querySelectorAll('.cat-section')];
      const emptyMsg = document.getElementById('empty-msg');

      function applyFilter() {
        const q = (searchInput.value || '').trim().toLowerCase();
        let totalVisible = 0;
        sections.forEach((sec) => {
          const cat = sec.getAttribute('data-cat-section');
          const catAllowed = activeCat === 'all' || activeCat === cat;
          let secVisible = 0;
          sec.querySelectorAll('.game-row').forEach((row) => {
            const matches = catAllowed && (!q || (row.getAttribute('data-search') || '').includes(q));
            row.style.display = matches ? '' : 'none';
            if (matches) { secVisible += 1; totalVisible += 1; }
          });
          sec.style.display = secVisible > 0 ? '' : 'none';
        });
        emptyMsg.style.display = totalVisible === 0 ? 'block' : 'none';
      }

      document.querySelectorAll('[data-filter-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCat = btn.getAttribute('data-filter-cat') || 'all';
          document.querySelectorAll('[data-filter-cat]').forEach((b) => {
            const sel = b === btn;
            b.classList.toggle('is-selected', sel);
            b.setAttribute('aria-pressed', sel ? 'true' : 'false');
          });
          applyFilter();
        });
      });

      searchInput.addEventListener('input', applyFilter);

      document.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const val = btn.getAttribute('data-copy-cmd') || '';
          if (!val) return;
          try {
            await navigator.clipboard.writeText(val);
            const prev = btn.textContent;
            btn.textContent = 'Copié';
            setTimeout(() => { btn.textContent = prev; }, 1200);
          } catch {}
        });
      });

      const dlg = document.getElementById('rule-dialog');
      const rTitle = document.getElementById('rule-title');
      const rCmds = document.getElementById('rule-cmds');
      const rList = document.getElementById('rule-list');
      document.querySelectorAll('[data-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const data = JSON.parse(btn.getAttribute('data-rule') || '{}');
          rTitle.textContent = data.title || 'Règles';
          rCmds.textContent = (data.cmd || '') + '  •  Raccourci : ' + (data.shortcut || '');
          rList.innerHTML = '';
          (data.rules || []).forEach((line) => {
            const li = document.createElement('li');
            li.textContent = String(line).replace(/\\*/g, '');
            rList.appendChild(li);
          });
          dlg.showModal();
        });
      });
      document.getElementById('rule-close').addEventListener('click', () => dlg.close());
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    })();
  </script>
</body>
</html>`;

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(gamesHtml);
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
