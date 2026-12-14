import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { config } from './config.js';
import { GameManager } from './games/gameManager.js';
import { handleIncomingMessage } from './commands/router.js';
import { startStatusServer } from './web/server.js';
import { useSupabaseAuthState } from './db/supabaseAuthState.js';

const AUTH_FOLDER = config.authDir;

// État partagé avec la page web de statut / QR Code
const connectionState = {
  connected: false,
  qr: null,
  pairingCode: null,
};

let activeSock = null;
let activeClearState = null;

async function resetSession() {
  connectionState.connected = false;
  connectionState.qr = null;
  connectionState.pairingCode = null;
  try {
    if (activeSock) {
      activeSock.ev.removeAllListeners();
      activeSock.end(undefined);
      activeSock = null;
    }
  } catch {}
  if (typeof activeClearState === 'function') {
    await activeClearState();
  }
  setTimeout(() => startBot(), 1500);
}

startStatusServer(() => connectionState, resetSession);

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

// Garde en mémoire les IDs des messages envoyés par le bot pour éviter de s'auto-déclencher
// tout en permettant au propriétaire du numéro de tester les commandes (!quiz, !top, etc.)
const sentBotMessageIds = new Set();
const groupNameCache = new Map();

function extractMessageText(message) {
  if (!message) return '';
  if (message.conversation) return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  if (message.videoMessage?.caption) return message.videoMessage.caption;
  if (message.ephemeralMessage?.message) {
    return extractMessageText(message.ephemeralMessage.message);
  }
  if (message.viewOnceMessage?.message) {
    return extractMessageText(message.viewOnceMessage.message);
  }
  return '';
}

async function resolveGroupName(sock, chatJid) {
  if (!chatJid.endsWith('@g.us')) return 'Discussion privée';
  if (groupNameCache.has(chatJid)) return groupNameCache.get(chatJid);

  try {
    const metadata = await sock.groupMetadata(chatJid);
    const subject = metadata?.subject || 'Groupe WhatsApp';
    groupNameCache.set(chatJid, subject);
    return subject;
  } catch {
    return 'Groupe WhatsApp';
  }
}

async function startBot() {
  const useRemoteAuth = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
  const auth = useRemoteAuth
    ? await useSupabaseAuthState()
    : await useMultiFileAuthState(AUTH_FOLDER);

  if (useRemoteAuth) {
    console.log('🔐 Session WhatsApp persistée dans Supabase (table whatsapp_auth)');
  }

  activeClearState = typeof auth.clearState === 'function' ? auth.clearState : null;
  const { state, saveCreds } = auth;
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: [config.botName, 'Chrome', '1.0.0'],
  });
  activeSock = sock;

  // Connexion par code d'appairage si PAIRING_PHONE_NUMBER est défini et pas encore enregistré
  if (config.pairingPhoneNumber && !sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(config.pairingPhoneNumber);
        connectionState.pairingCode = code;
        console.log(`\n🔐 Code d'appairage WhatsApp : ${code}\n`);
      } catch (err) {
        console.error('Impossible de générer le code d’appairage :', err.message);
      }
    }, 3000);
  }

  const sendMessage = async (jid, text, mentions = []) => {
    const sent = await sock.sendMessage(jid, {
      text,
      ...(mentions.length > 0 ? { mentions } : {}),
    });
    if (sent?.key?.id) {
      sentBotMessageIds.add(sent.key.id);
      if (sentBotMessageIds.size > 500) {
        const first = sentBotMessageIds.values().next().value;
        sentBotMessageIds.delete(first);
      }
    }
  };

  const gameManager = new GameManager(sendMessage);

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && !config.pairingPhoneNumber) {
      connectionState.qr = qr;
      connectionState.connected = false;
      console.log('\n📱 Scanne ce QR code avec WhatsApp (ou ouvre la page web du bot) :\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'close') {
      connectionState.connected = false;
      const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(
        `🔌 Connexion fermée (code ${statusCode ?? 'inconnu'}). Reconnexion : ${shouldReconnect ? 'oui' : 'non'}`
      );
      if (shouldReconnect) {
        setTimeout(() => startBot(), 3000);
      } else {
        connectionState.qr = null;
        console.log('⚠️ Session WhatsApp expirée/déconnectée. Réinitialisation pour nouveau QR code…');
        if (useRemoteAuth && typeof auth.clearState === 'function') {
          auth.clearState()
            .then(() => setTimeout(() => startBot(), 3000))
            .catch((err) => console.error('Erreur clearState:', err.message));
        }
      }
    } else if (connection === 'open') {
      connectionState.connected = true;
      connectionState.qr = null;
      connectionState.pairingCode = null;
      console.log(`\n🚀 ${config.botName} connecté à WhatsApp avec succès !`);
      console.log(`📌 Préfixe des commandes : ${config.prefix}`);
      console.log(`💬 Tape "${config.prefix}aide" dans un groupe WhatsApp pour commencer.\n`);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      try {
        if (!msg.message) continue;
        if (msg.key.remoteJid === 'status@broadcast') continue;

        // Ignorer uniquement les messages envoyés par le bot lui-même
        if (msg.key.id && sentBotMessageIds.has(msg.key.id)) continue;

        const chatJid = msg.key.remoteJid;
        const isGroup = chatJid.endsWith('@g.us');
        if (!isGroup && !config.allowPrivateChat) continue;

        const text = extractMessageText(msg.message);
        if (!text) continue;

        const senderJid = isGroup
          ? msg.key.participant || sock.user?.id
          : msg.key.fromMe
            ? sock.user?.id
            : chatJid;

        // Normalise le JID de l'expéditeur (enlève le suffixe :device éventuel)
        const normalizedSenderJid = (senderJid || '').replace(/:\d+@/, '@');
        const senderName = msg.pushName || normalizedSenderJid.split('@')[0];
        const groupName = await resolveGroupName(sock, chatJid);

        const mentionedJids = (
          msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
        ).map((j) => j.replace(/:\d+@/, '@'));

        await handleIncomingMessage({
          chatJid,
          groupName,
          senderJid: normalizedSenderJid,
          senderName,
          text,
          mentionedJids,
          gameManager,
          sendMessage,
        });
      } catch (err) {
        console.error('Erreur lors du traitement du message :', err);
      }
    }
  });
}

startBot().catch((err) => {
  console.error('Erreur fatale au démarrage du bot :', err);
  process.exit(1);
});
