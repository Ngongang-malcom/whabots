import http from 'node:http';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';

/**
 * Petit serveur HTTP intégré pour l'hébergement cloud (Railway, VPS, etc.) :
 * - GET /health : healthcheck JSON
 * - GET /       : affiche l'état du bot et le QR Code scannable dans le navigateur
 */
export function startStatusServer(getStatus, onResetSession) {
  const server = http.createServer(async (req, res) => {
    const state = getStatus();

    if (req.url === '/reset' && req.method === 'POST') {
      if (typeof onResetSession === 'function') {
        await onResetSession();
      }
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          botName: config.botName,
          connected: state.connected,
          storage: scoreRepository.getMode(),
        })
      );
      return;
    }

    if (req.url === '/' || req.url?.startsWith('/?')) {
      let bodyHtml = '';

      if (state.connected) {
        bodyHtml = `
          <div class="badge ok">✅ Connecté à WhatsApp</div>
          <p><strong>${config.botName}</strong> est en ligne 24h/24.</p>
          <p class="muted">Ajoute le numéro du bot dans un groupe WhatsApp et tape <code>${config.prefix}aide</code> ou <code>${config.prefix}quiz</code> !</p>
          <form method="POST" action="/reset" onsubmit="return confirm('Déconnecter cet appareil pour en connecter un nouveau ?')">
            <button type="submit" class="btn">🔄 Connecter un nouvel appareil</button>
          </form>
        `;
      } else if (state.pairingCode) {
        bodyHtml = `
          <div class="badge wait">🔐 Code d'appairage prêt</div>
          <p>Dans WhatsApp → <em>Appareils connectés → Connecter un appareil → Connecter avec un numéro</em> :</p>
          <div class="code">${state.pairingCode}</div>
          <p class="muted">Actualisation automatique toutes les 5 secondes…</p>
        `;
      } else if (state.qr) {
        const dataUrl = await QRCode.toDataURL(state.qr, { width: 300, margin: 2 });
        bodyHtml = `
          <div class="badge wait">📱 En attente de scan</div>
          <p>Scanne ce QR Code avec WhatsApp (<em>Appareils connectés → Connecter un appareil</em>) :</p>
          <img src="${dataUrl}" alt="WhatsApp QR Code" class="qr" />
          <p class="muted">Cette page s'actualise automatiquement toutes les 5 secondes.</p>
        `;
      } else {
        bodyHtml = `
          <div class="badge wait">⏳ Démarrage en cours…</div>
          <p>Initialisation de la session WhatsApp…</p>
          <p class="muted">Actualisation automatique dans 5 secondes.</p>
        `;
      }

      const refreshMeta = state.connected ? '' : '<meta http-equiv="refresh" content="5" />';

      const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${refreshMeta}
  <title>${config.botName} — Statut</title>
  <style>
    body {
      margin: 0; font-family: system-ui, -apple-system, sans-serif;
      background: #0b141a; color: #e9edef;
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      padding: 24px; box-sizing: border-box;
    }
    .card {
      background: #111b21; border: 1px solid #222e35; border-radius: 16px;
      padding: 32px; max-width: 440px; width: 100%; text-align: center;
      box-shadow: 0 12px 32px rgba(0,0,0,0.4);
    }
    h1 { margin: 0 0 16px; font-size: 1.5rem; }
    .badge {
      display: inline-block; padding: 6px 14px; border-radius: 999px;
      font-weight: 600; font-size: 0.9rem; margin-bottom: 16px;
    }
    .badge.ok { background: #005c4b; color: #d9fdd3; }
    .badge.wait { background: #3b2f10; color: #ffd166; }
    .qr { border-radius: 12px; background: #fff; padding: 8px; margin: 12px 0; max-width: 100%; }
    .code {
      font-size: 2rem; letter-spacing: 0.2em; font-weight: 700;
      background: #202c33; padding: 14px 20px; border-radius: 12px; margin: 16px 0;
    }
    .muted { color: #8696a0; font-size: 0.9rem; }
    code { background: #202c33; padding: 2px 6px; border-radius: 6px; }
    .btn {
      margin-top: 16px; background: #202c33; color: #e9edef; border: 1px solid #374852;
      padding: 10px 16px; border-radius: 10px; cursor: pointer; font-size: 0.9rem; font-weight: 600;
    }
    .btn:hover { background: #2a3942; }
    .footer { margin-top: 20px; padding-top: 14px; border-top: 1px solid #222e35; font-size: 0.8rem; color: #8696a0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🎮 ${config.botName}</h1>
    ${bodyHtml}
    <div class="footer">Stockage : <strong>${scoreRepository.getMode()}</strong></div>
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
    console.log(`🌐 Page de statut & QR Code disponible sur http://0.0.0.0:${port}`);
  });

  return server;
}
