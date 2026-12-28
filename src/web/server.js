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

/**
 * Tableau de bord web multi-appareils :
 * - GET  /health               : healthcheck JSON
 * - GET  /                     : affiche tous les appareils connectés / en attente de QR code
 * - POST /sessions/add         : ajoute un nouvel appareil WhatsApp
 * - POST /sessions/:id/reset   : déconnecte un appareil et génère un nouveau QR code
 * - POST /sessions/:id/delete  : supprime un appareil
 */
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
          recentEvents: sessionManager.recentEvents || [],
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
      // Protège toute session déjà connectée par le code admin ; autorise en 1 clic la régénération d'un QR non connecté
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
      const anyWaiting = devices.some((d) => !d.connected && !d.qrPaused);

      const cardsHtml = await Promise.all(
        devices.map(async (dev) => {
          let stateHtml = '';
          if (dev.connected) {
            stateHtml = `
              <div class="badge ok">✅ Connecté${dev.phoneNumber ? ` (+${escapeHtml(dev.phoneNumber)})` : ''}</div>
              <p class="muted">En ligne 24h/24 — tape <code>${config.prefix}aide</code> dans un groupe !</p>
            `;
          } else if (dev.pairingCode) {
            stateHtml = `
              <div class="badge wait">🔐 Code d'appairage</div>
              <div class="code">${escapeHtml(dev.pairingCode)}</div>
              <p class="muted">WhatsApp → Appareils connectés → Connecter avec un numéro</p>
            `;
          } else if (dev.qr) {
            const dataUrl = await QRCode.toDataURL(dev.qr, { width: 260, margin: 2 });
            stateHtml = `
              <div class="badge wait">📱 En attente de scan</div>
              <img src="${dataUrl}" alt="QR Code" class="qr" />
            `;
          } else if (dev.qrPaused) {
            stateHtml = `
              <div class="badge wait">⏸️ QR en veille (anti-spam)</div>
              <p class="muted">Clique sur <strong>🔄 Rescanner</strong> ci-dessous dès que tu es prêt à scanner le QR Code.</p>
            `;
          } else {
            stateHtml = `
              <div class="badge wait">⏳ Démarrage…</div>
              <p class="muted">Génération du QR Code en cours…</p>
            `;
          }

          const resetFormOnsubmit = dev.connected
            ? `onsubmit="const c=prompt('Code admin requis pour réinitialiser la session connectée :'); if(!c) return false; this.adminCode.value=c; return true;"`
            : '';

          return `
            <div class="card">
              <h2>📱 ${escapeHtml(dev.label)}</h2>
              ${stateHtml}
              <div class="actions">
                <form method="POST" action="/sessions/${encodeURIComponent(dev.id)}/reset" ${resetFormOnsubmit}>
                  <input type="hidden" name="adminCode" value="" />
                  <button type="submit" class="btn">🔄 ${dev.connected ? 'Rescanner' : 'Nouveau QR'}</button>
                </form>
                <form method="POST" action="/sessions/${encodeURIComponent(dev.id)}/delete" onsubmit="const c=prompt('Code admin requis pour supprimer cet appareil :'); if(!c) return false; this.adminCode.value=c; return true;">
                  <input type="hidden" name="adminCode" value="" />
                  <button type="submit" class="btn danger">🗑️ Supprimer</button>
                </form>
              </div>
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
  <title>${escapeHtml(config.botName)} — Multi-Appareils</title>
  <style>
    body {
      margin: 0; font-family: system-ui, -apple-system, sans-serif;
      background: #0b141a; color: #e9edef; padding: 24px;
    }
    .container { max-width: 960px; margin: 0 auto; }
    header { text-align: center; margin-bottom: 24px; }
    h1 { margin: 0 0 8px; font-size: 1.7rem; }
    h2 { margin: 0 0 12px; font-size: 1.15rem; }
    .grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
      gap: 20px; margin-bottom: 28px;
    }
    .card {
      background: #111b21; border: 1px solid #222e35; border-radius: 16px;
      padding: 24px; text-align: center; box-shadow: 0 10px 28px rgba(0,0,0,0.35);
    }
    .badge {
      display: inline-block; padding: 6px 14px; border-radius: 999px;
      font-weight: 600; font-size: 0.85rem; margin-bottom: 12px;
    }
    .badge.ok { background: #005c4b; color: #d9fdd3; }
    .badge.wait { background: #3b2f10; color: #ffd166; }
    .qr { border-radius: 12px; background: #fff; padding: 8px; margin: 8px auto; display: block; max-width: 100%; }
    .code {
      font-size: 1.8rem; letter-spacing: 0.18em; font-weight: 700;
      background: #202c33; padding: 12px 16px; border-radius: 10px; margin: 12px 0;
    }
    .muted { color: #8696a0; font-size: 0.88rem; }
    code { background: #202c33; padding: 2px 6px; border-radius: 6px; }
    .actions { display: flex; gap: 10px; justify-content: center; margin-top: 14px; }
    .btn {
      background: #202c33; color: #e9edef; border: 1px solid #374852;
      padding: 9px 14px; border-radius: 10px; cursor: pointer; font-size: 0.85rem; font-weight: 600;
    }
    .btn:hover { background: #2a3942; }
    .btn.primary { background: #00a884; color: #0b141a; border-color: #00a884; }
    .btn.primary:hover { background: #06cf9c; }
    .btn.danger { border-color: #6b2429; color: #ffb3b8; }
    .add-box {
      background: #111b21; border: 1px solid #222e35; border-radius: 16px;
      padding: 20px; max-width: 520px; margin: 0 auto;
    }
    .form-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    input {
      flex: 1; min-width: 160px; padding: 10px 12px; border-radius: 10px;
      border: 1px solid #374852; background: #202c33; color: #e9edef; font-size: 0.9rem;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>🎮 ${escapeHtml(config.botName)} — Multi-Appareils</h1>
      <p class="muted">Stockage : <strong>${scoreRepository.getMode()}</strong> • Appareils actifs : <strong>${devices.filter((d) => d.connected).length}/${devices.length}</strong> (max 5)</p>
      ${authDenied ? '<p style="color:#ffb3b8;font-weight:600;">🔒 Code admin invalide — action refusée.</p>' : ''}
    </header>

    <div class="grid">
      ${cardsHtml.join('\n') || '<div class="card"><p class="muted">Aucun appareil configuré. Ajoute-en un ci-dessous !</p></div>'}
    </div>

    <div class="add-box">
      <h2>➕ Ajouter un appareil WhatsApp</h2>
      <p class="muted">Laisse le numéro vide pour un QR Code, ou indique le numéro international sans + (ex: 2376XXXXXXXX) pour un code à 8 chiffres.</p>
      <form method="POST" action="/sessions/add" class="form-row">
        <input type="password" name="adminCode" placeholder="Code admin requis" required />
        <input type="text" name="label" placeholder="Nom (ex: Téléphone 2)" />
        <input type="text" name="pairingPhone" placeholder="Numéro optionnel (sans +)" />
        <button type="submit" class="btn primary">Ajouter</button>
      </form>
    </div>
  </div>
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
    console.log(`🌐 Dashboard Multi-Appareils disponible sur http://0.0.0.0:${port}`);
  });

  return server;
}
