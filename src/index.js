import { config } from './config.js';
import { SessionManager } from './whatsapp/sessionManager.js';
import { startStatusServer } from './web/server.js';
import { scoreRepository } from './db/repository.js';
import { isGroupPaused } from './commands/router.js';

const sessionManager = new SessionManager();

startStatusServer(sessionManager);

// Vérifie automatiquement (chaque minute) :
// 1. Le passage au 1er du mois (minuit heure du Cameroun) pour clôturer la saison
// 2. Les transitions automatiques du Tournoi Hebdomadaire (Qualifications -> Quarts -> Demis -> Finale -> Champion) avec @tous
// 3. Le rappel quotidien (20h15) et le lancement automatique de l'épreuve du jour (20h30 heure du Cameroun) avec @tous
async function checkScheduledCompetitions() {
  try {
    // Attend qu'au moins un appareil WhatsApp soit réellement connecté avant d'envoyer les annonces
    if (!sessionManager.hasConnectedDevice()) return;

    const rollover = await scoreRepository.checkAndRolloverMonthlySeason();
    if (rollover) {
      console.log(
        `🏆 Nouvelle saison automatique lancée : ${rollover.newSeason.name} (${rollover.trophiesAwarded} trophée(s) attribués)`
      );
    }

    const weeklyEvent = await scoreRepository.advanceWeeklyTournamentIfNeeded();
    if (weeklyEvent?.announcement) {
      console.log(`🏟️ Tournoi Hebdo auto : ${weeklyEvent.type}`);
      const liveGroups = await sessionManager.getAllParticipatingGroupJids();
      const allGroups = [...new Set([...(weeklyEvent.targetGroups || []), ...liveGroups])];
      for (const gJid of allGroups) {
        if (isGroupPaused(gJid)) continue;
        await sessionManager.broadcastToGroupAll(gJid, weeklyEvent.announcement).catch(() => {});
      }
    }

    const dailyEvent = await scoreRepository.checkDailyTournamentSchedule();
    if (dailyEvent?.announcement) {
      console.log(`⏰ Événement quotidien Tournoi Hebdo : ${dailyEvent.type}`);
      const liveGroups = await sessionManager.getAllParticipatingGroupJids();
      const allGroups = [...new Set([...(dailyEvent.targetGroups || []), ...liveGroups])];
      for (const gJid of allGroups) {
        if (isGroupPaused(gJid)) continue;
        await sessionManager.broadcastToGroupAll(gJid, dailyEvent.announcement).catch(() => {});
        if (dailyEvent.type === 'launch' && dailyEvent.autoGame) {
          await sessionManager
            .autoStartTournamentGame(gJid, dailyEvent.autoGame, dailyEvent.autoArgs)
            .catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('Erreur vérification compétitions automatiques :', err?.message || err);
  }
}
setTimeout(checkScheduledCompetitions, 15 * 1000).unref();
setInterval(checkScheduledCompetitions, 60 * 1000).unref();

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
