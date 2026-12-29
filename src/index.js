import { config } from './config.js';
import { SessionManager } from './whatsapp/sessionManager.js';
import { startStatusServer } from './web/server.js';
import { scoreRepository } from './db/repository.js';
import { ensureRouterStateLoaded, isGroupPaused } from './commands/router.js';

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
    await ensureRouterStateLoaded();

    // IMPORTANT : Toujours faire avancer / clôturer la semaine AVANT la bascule mensuelle du 1er à 00h00,
    // afin qu'un dimanche tombant le dernier jour du mois crédite bien son Champion Hebdo à la saison qui s'achève !
    const enabledGroups = await scoreRepository.getWeeklyEnabledGroups();

    const weeklyEvent = await scoreRepository.advanceWeeklyTournamentIfNeeded();
    if (weeklyEvent?.announcement && enabledGroups.length > 0) {
      console.log(`🏟️ Tournoi Hebdo auto : ${weeklyEvent.type}`);
      for (const gJid of enabledGroups) {
        if (isGroupPaused(gJid)) continue;
        await sessionManager.broadcastToGroupAll(gJid, weeklyEvent.announcement).catch(() => {});
      }
    }

    const rollover = await scoreRepository.checkAndRolloverMonthlySeason();
    if (rollover) {
      console.log(
        `🏆 Nouvelle saison automatique lancée : ${rollover.newSeason.name} (${rollover.trophiesAwarded} trophée(s) attribués)`
      );
    }
    // Publication automatique du Défi Quotidien (dès 09h00 heure du Cameroun) dans tous les groupes actifs (!Yuri on)
    const dailyPlan = await scoreRepository.getDailyChallengeBroadcastPlan();
    for (const gJid of dailyPlan.alreadySentGroups || []) {
      if (!isGroupPaused(gJid)) {
        await sessionManager.autoPublishDailyChallenge(gJid, { silentWarmOnly: true }).catch(() => {});
      }
    }
    for (const gJid of dailyPlan.pendingGroups || []) {
      if (isGroupPaused(gJid)) continue;
      const published = await sessionManager.autoPublishDailyChallenge(gJid).catch(() => false);
      if (published) {
        await scoreRepository.markDailyChallengeBroadcastSent(gJid, dailyPlan.dateKey);
        console.log(`🌞 Défi quotidien publié automatiquement dans ${gJid} (${dailyPlan.dateKey})`);
      }
    }

    // Choc des 4 Champions Hebdo -> Grande Finale Mensuelle de la Saison (prioritaire sur le planning hebdo pour zéro collision !)
    const monthlyFinaleEvent = await scoreRepository.checkMonthlyChampionsFinaleSchedule();
    if (monthlyFinaleEvent?.announcement && enabledGroups.length > 0) {
      console.log(`👑 Événement Grande Finale Mensuelle (${monthlyFinaleEvent.type} — ${monthlyFinaleEvent.seasonName})`);
      for (const gJid of enabledGroups) {
        if (isGroupPaused(gJid)) continue;
        await sessionManager.broadcastToGroupAll(gJid, monthlyFinaleEvent.announcement).catch(() => {});
        if (monthlyFinaleEvent.type === 'monthly_finale_launch') {
          await sessionManager
            .autoStartMonthlyChampionsFinale(
              gJid,
              monthlyFinaleEvent.competitors,
              monthlyFinaleEvent.seasonName
            )
            .catch(() => {});
        }
      }
    }

    const dailyEvent = await scoreRepository.checkDailyTournamentSchedule();
    if (dailyEvent?.announcement && enabledGroups.length > 0) {
      console.log(`⏰ Événement quotidien Tournoi Hebdo : ${dailyEvent.type}`);
      for (const gJid of enabledGroups) {
        if (isGroupPaused(gJid)) continue;
        await sessionManager.broadcastToGroupAll(gJid, dailyEvent.announcement).catch(() => {});
        if (dailyEvent.type === 'launch' && dailyEvent.autoGame) {
          await sessionManager
            .autoStartTournamentGame(gJid, dailyEvent.autoGame, dailyEvent.autoArgs, {
              prefer1v1Duels: Boolean(dailyEvent.prefer1v1Duels),
              phaseLabel: dailyEvent.phaseLabel || '',
            })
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

let shuttingDown = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`🛑 Signal ${signal} reçu — sauvegarde des clés Signal & fermeture propre…`);
    await Promise.race([
      sessionManager.shutdownAll().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 3500)),
    ]);
    process.exit(0);
  });
}

// Sur Render (rolling deploy), attend 4s après l'ouverture de /health pour laisser l'ancien conteneur
// recevoir SIGTERM et fermer son socket WhatsApp AVANT d'ouvrir le nouveau (évite tout conflit 440/500 !)
const bootDelayMs = process.env.RENDER || process.env.RENDER_EXTERNAL_URL ? 8000 : 0;
ensureRouterStateLoaded().catch(() => {});
scoreRepository.preloadFastCaches?.().catch(() => {});
setTimeout(() => {
  sessionManager.initAllSessions().catch((err) => {
    console.error('Erreur fatale au démarrage du bot :', err);
    process.exit(1);
  });
}, bootDelayMs);
