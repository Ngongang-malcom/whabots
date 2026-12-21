import { config } from './config.js';
import { SessionManager } from './whatsapp/sessionManager.js';
import { startStatusServer } from './web/server.js';
import { scoreRepository } from './db/repository.js';

const sessionManager = new SessionManager();

startStatusServer(sessionManager);

// Vérifie automatiquement :
// 1. Le passage au 1er du mois (minuit heure du Cameroun) pour clôturer la saison
// 2. Les transitions automatiques du Tournoi Hebdomadaire (Qualifications -> Quarts -> Demis -> Finale -> Champion)
async function checkScheduledCompetitions() {
  try {
    const rollover = await scoreRepository.checkAndRolloverMonthlySeason();
    if (rollover) {
      console.log(
        `🏆 Nouvelle saison automatique lancée : ${rollover.newSeason.name} (${rollover.trophiesAwarded} trophée(s) attribués)`
      );
    }

    const weeklyEvent = await scoreRepository.advanceWeeklyTournamentIfNeeded();
    if (weeklyEvent?.announcement) {
      console.log(`🏟️ Tournoi Hebdo auto : ${weeklyEvent.type}`);
      const activeSock = [...sessionManager.sessions.values()].find((s) => s.connected && s.sock)?.sock;
      if (activeSock && Array.isArray(weeklyEvent.targetGroups)) {
        for (const gJid of weeklyEvent.targetGroups) {
          await activeSock.sendMessage(gJid, { text: weeklyEvent.announcement }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('Erreur vérification compétitions automatiques :', err?.message || err);
  }
}
checkScheduledCompetitions();
setInterval(checkScheduledCompetitions, 15 * 60 * 1000).unref();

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
