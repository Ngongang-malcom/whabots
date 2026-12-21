import { config } from './config.js';
import { SessionManager } from './whatsapp/sessionManager.js';
import { startStatusServer } from './web/server.js';
import { scoreRepository } from './db/repository.js';

const sessionManager = new SessionManager();

startStatusServer(sessionManager);

// Vérifie automatiquement le passage au 1er du mois (minuit heure du Cameroun) pour clôturer la saison
async function checkMonthlySeason() {
  try {
    const rollover = await scoreRepository.checkAndRolloverMonthlySeason();
    if (rollover) {
      console.log(
        `🏆 Nouvelle saison automatique lancée : ${rollover.newSeason.name} (${rollover.trophiesAwarded} trophée(s) attribués)`
      );
    }
  } catch (err) {
    console.error('Erreur vérification saison mensuelle :', err?.message || err);
  }
}
checkMonthlySeason();
setInterval(checkMonthlySeason, 15 * 60 * 1000).unref();

// Garde le service éveillé sur Render (plan Free) en pinguant /health toutes les 10 min
const externalUrl = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || '';
if (externalUrl) {
  const healthUrl = `${externalUrl.replace(/\/$/, '')}/health`;
  setInterval(() => {
    fetch(healthUrl).catch(() => {});
  }, 10 * 60 * 1000);
  console.log(`💓 Keep-alive activé sur ${healthUrl} (toutes les 10 min)`);
}

process.on('unhandledRejection', (reason) => {
  console.error('⚠️ Rejet de promesse non géré (intercepté) :', reason);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`🛑 Signal ${signal} reçu — fermeture propre des sessions WhatsApp…`);
    sessionManager.shutdownAll();
    process.exit(0);
  });
}

sessionManager.initAllSessions().catch((err) => {
  console.error('Erreur fatale au démarrage du bot :', err);
  process.exit(1);
});
