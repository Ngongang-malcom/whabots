import path from 'node:path';
import fs from 'node:fs/promises';
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';
import { GameManager } from '../games/gameManager.js';
import { handleIncomingMessage } from '../commands/router.js';
import { SURPRISE_AI_TOPICS } from '../games/weeklyTournament.js';
import {
  deleteSessionRecord,
  listSavedSessions,
  saveSessionRecord,
  useSupabaseAuthState,
} from '../db/supabaseAuthState.js';

const MAX_SESSIONS = 5;
const MAX_UNPAIRED_QR_CYCLES = 15;
const MIN_VALID_WA_REV = 1060000000;
const FALLBACK_WA_VERSION = [2, 3000, 1060827762];
let cachedWaVersion = null;
let cachedWaVersionAt = 0;

function isModernWaVersion(version) {
  return (
    Array.isArray(version) &&
    version.length === 3 &&
    Number(version[0]) === 2 &&
    Number(version[2]) >= MIN_VALID_WA_REV
  );
}

async function resolveBaileysVersion() {
  const now = Date.now();
  if (cachedWaVersion && now - cachedWaVersionAt < 6 * 60 * 60 * 1000) {
    return cachedWaVersion;
  }

  let best = [...FALLBACK_WA_VERSION];

  // Note : fetchLatestWaWebVersion & fetchLatestBaileysVersion ne lèvent PAS d'erreur en cas d'échec,
  // ils retournent { version: [2, 3000, 1015901307], isLatest: false } (rejeté en code 405 par WhatsApp !).
  // On vérifie donc strictement isLatest === true ET revision >= MIN_VALID_WA_REV.
  try {
    const res = await fetchLatestBaileysVersion();
    if (res?.isLatest && isModernWaVersion(res.version) && res.version[2] > best[2]) {
      best = res.version;
    }
  } catch {}

  if (typeof fetchLatestWaWebVersion === 'function') {
    try {
      const res = await fetchLatestWaWebVersion({});
      if (res?.isLatest && isModernWaVersion(res.version) && res.version[2] > best[2]) {
        best = res.version;
      }
    } catch {}
  }

  cachedWaVersion = best;
  cachedWaVersionAt = now;
  console.log(`📡 Version WhatsApp Web sélectionnée : ${best.join('.')}`);
  return best;
}

function extractMessageText(message) {
  if (!message) return '';
  if (message.conversation) return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  if (message.videoMessage?.caption) return message.videoMessage.caption;
  if (message.editedMessage?.message?.protocolMessage?.editedMessage) {
    return extractMessageText(message.editedMessage.message.protocolMessage.editedMessage);
  }
  if (message.protocolMessage?.editedMessage) {
    return extractMessageText(message.protocolMessage.editedMessage);
  }
  if (message.deviceSentMessage?.message) {
    return extractMessageText(message.deviceSentMessage.message);
  }
  if (message.groupMentionedMessage?.message) {
    return extractMessageText(message.groupMentionedMessage.message);
  }
  if (message.associatedChildMessage?.message) {
    return extractMessageText(message.associatedChildMessage.message);
  }
  if (message.ephemeralMessage?.message) {
    return extractMessageText(message.ephemeralMessage.message);
  }
  if (message.viewOnceMessage?.message) {
    return extractMessageText(message.viewOnceMessage.message);
  }
  if (message.viewOnceMessageV2?.message) {
    return extractMessageText(message.viewOnceMessageV2.message);
  }
  if (message.documentWithCaptionMessage?.message) {
    return extractMessageText(message.documentWithCaptionMessage.message);
  }
  return '';
}

export class SessionManager {
  constructor() {
    /**
     * Map<sessionId, { id, label, pairingPhone, connected, qr, pairingCode, phoneNumber, sock, clearState, stopped }>
     */
    this.sessions = new Map();
    this.useRemoteAuth = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
    this.recentEvents = [];

    // Garde anti-gel Baileys 6.7.16 ultra-rapide (toutes les 200ms -> déblocage en <= 400ms max) :
    this.bufferUnstickTimer = setInterval(() => {
      for (const runtime of this.sessions.values()) {
        if (runtime.stopped || !runtime.connected || !runtime.sock?.ev) continue;
        const buffering = Boolean(runtime.sock.ev.isBuffering?.());
        if (buffering) {
          runtime.bufferingTicks = (runtime.bufferingTicks || 0) + 1;
          if (runtime.bufferingTicks >= 2) {
            runtime.bufferingTicks = 0;
            try {
              runtime.sock.ev.flush?.();
            } catch {}
          }
        } else {
          runtime.bufferingTicks = 0;
        }
      }
    }, 200);
    this.bufferUnstickTimer.unref?.();

    // Watchdog 60s : relance toute session tombée OU socket WebSocket zombie + maintient les pre-keys Signal sur WhatsApp
    this.watchdogTimer = setInterval(() => {
      const now = Date.now();
      for (const runtime of this.sessions.values()) {
        if (runtime.stopped || runtime.qrPaused || runtime.starting || runtime.reconnectTimer) continue;
        if (runtime.qr || runtime.pairingCode) continue;

        if (runtime.connected && runtime.sock) {
          const wsState = runtime.sock.ws?.readyState;
          if (wsState !== undefined && wsState !== 1) {
            runtime.connected = false;
            this.logEvent(`[${runtime.label}] watchdog: socket zombie détecté (wsState=${wsState}) -> reconnexion…`);
            this.scheduleReconnect(runtime, 1000);
            continue;
          }
          try {
            runtime.sock.ws?.ping?.();
          } catch {}
          // Renouvelle les pre-keys Signal sur le serveur WhatsApp toutes les 25 min pour éviter l'épuisement après plusieurs heures
          if (now - (runtime.lastPreKeyCheckAt || 0) > 25 * 60 * 1000) {
            runtime.lastPreKeyCheckAt = now;
            runtime.sock.uploadPreKeysToServerIfRequired?.().catch(() => {});
          }
          continue;
        }

        const idleMs = now - (runtime.lastAttemptAt || 0);
        if (idleMs > 90 * 1000) {
          this.logEvent(`[${runtime.label}] watchdog: relance automatique de la session…`);
          this.scheduleReconnect(runtime, 1000);
        }
      }
    }, 60 * 1000);
    this.watchdogTimer.unref?.();
  }

  scheduleReconnect(runtime, delayMs = 3000) {
    if (!runtime || runtime.stopped) return;
    if (runtime.reconnectTimer) {
      clearTimeout(runtime.reconnectTimer);
      runtime.reconnectTimer = null;
    }
    runtime.reconnectTimer = setTimeout(async () => {
      runtime.reconnectTimer = null;
      if (runtime.stopped || runtime.connected) return;
      try {
        await this.startSession({
          id: runtime.id,
          label: runtime.label,
          pairingPhone: runtime.pairingPhone,
        });
        runtime.failCount = 0;
      } catch (err) {
        runtime.failCount = (runtime.failCount || 0) + 1;
        const nextDelay = Math.min(60_000, 3000 * Math.pow(2, Math.min(4, runtime.failCount)));
        this.logEvent(
          `[${runtime.label}] startSession erreur (${err?.message || err}) -> retry dans ${Math.round(nextDelay / 1000)}s`
        );
        this.scheduleReconnect(runtime, nextDelay);
      }
    }, delayMs);
  }

  logEvent(entry) {
    const line = `[${new Date().toISOString().slice(11, 19)}] ${entry}`;
    console.log(line);
    this.recentEvents.push(line);
    if (this.recentEvents.length > 25) {
      this.recentEvents.shift();
    }
    this.scheduleTelemetryFlush();
  }

  scheduleTelemetryFlush() {
    if (!this.useRemoteAuth || this.telemetryTimer) return;
    this.telemetryTimer = setTimeout(() => {
      this.telemetryTimer = null;
      const snapshot = {
        ts: new Date().toISOString(),
        pid: process.pid,
        uptimeSec: Math.round(process.uptime()),
        geminiModel: config.geminiModel,
        devices: this.getSessionsStatus().map((d) => ({
          id: d.id,
          label: d.label,
          connected: d.connected,
          qrPaused: d.qrPaused,
          hasQr: Boolean(d.qr),
        })),
        events: this.recentEvents.slice(-20).map((e) =>
          // Masque le contenu des messages pour la confidentialité
          e.replace(/: ".*"$/, '')
        ),
      };
      scoreRepository.supabase
        ?.from('whatsapp_auth')
        .upsert({ key: 'bot::telemetry', value: snapshot }, { onConflict: 'key' })
        .then(() => {})
        .catch(() => {});
    }, 2500);
    this.telemetryTimer.unref?.();
  }

  getSessionsStatus() {
    return [...this.sessions.values()].map((s) => ({
      id: s.id,
      label: s.label,
      connected: s.connected,
      qr: s.qr,
      qrPaused: Boolean(s.qrPaused),
      pairingCode: s.pairingCode,
      phoneNumber: s.phoneNumber,
      connectedAt: s.connectedAt || null,
      lastRxAt: s.lastRxAt || null,
      lastTxAt: s.lastTxAt || null,
      lastTxErrAt: s.lastTxErrAt || null,
      lastTxErrMsg: s.lastTxErrMsg || null,
    }));
  }

  async initAllSessions() {
    if (this.useRemoteAuth) {
      try {
        const saved = await listSavedSessions();
        if (saved.length > 0) {
          console.log(`📱 Restauration de ${saved.length} appareil(s) WhatsApp depuis Supabase…`);
          for (const row of saved) {
            this.startSession({
              id: row.id,
              label: row.label,
              pairingPhone: row.pairing_phone || '',
            }).catch((err) => {
              const rt = this.sessions.get(row.id);
              this.logEvent(`[${row.label || row.id}] erreur boot (${err?.message || err}), retry auto…`);
              if (rt) this.scheduleReconnect(rt, 5000);
            });
          }
          return;
        }
      } catch (err) {
        // Ne crée JAMAIS une nouvelle session vide si Supabase est momentanément injoignable au démarrage !
        console.error(`⚠️ Supabase injoignable au démarrage (${err?.message || err}) — nouvel essai dans 10s…`);
        setTimeout(() => {
          this.initAllSessions().catch(() => {});
        }, 10_000);
        return;
      }
    }

    // Crée un premier appareil par défaut s'il n'y en a aucun
    await this.createSession({
      id: 'default',
      label: 'Appareil 1',
      pairingPhone: config.pairingPhoneNumber || '',
    });
  }

  async createSession({ id = null, label = '', pairingPhone = '' } = {}) {
    if (this.sessions.size >= MAX_SESSIONS) {
      throw new Error(`Limite de ${MAX_SESSIONS} appareils simultanés atteinte.`);
    }

    const sessionId = id || `dev-${Date.now().toString(36)}`;
    const cleanPhone = String(pairingPhone || '').replace(/\D/g, '');
    const cleanLabel = (label || '').trim() || `Appareil ${this.sessions.size + 1}`;

    if (this.useRemoteAuth) {
      await saveSessionRecord({ id: sessionId, label: cleanLabel, pairingPhone: cleanPhone });
    }

    await this.startSession({ id: sessionId, label: cleanLabel, pairingPhone: cleanPhone });
    return sessionId;
  }

  async startSession({ id, label, pairingPhone = '' }) {
    const runtime = this.sessions.get(id) || {
      id,
      label: label || id,
      pairingPhone,
      connected: false,
      qr: null,
      pairingCode: null,
      phoneNumber: null,
      sock: null,
      authBundle: null, // Conserve creds + SignalKeyStore en mémoire entre deux reconnexions WebSocket
      clearState: null,
      stopped: false,
      qrPaused: false,
      qrCycles: 0,
      starting: false,
      reconnectTimer: null,
      failCount: 0,
      badSessionCount: 0,
      loggedOutCount: 0,
      lastAttemptAt: 0,
      sentBotMessageIds: new Set(),
      processedMessageIds: new Set(), // Déduplication des messages traités (upsert + retry/update)
      sentMessageStore: new Map(), // keyId -> proto.IMessage (pour Baileys getMessage / retry receipts)
      chatQueues: new Map(), // chatJid -> Promise (file séquentielle par groupe pour zéro message perdu)
      groupNameCache: new Map(),
      lastStickerByChat: new Map(), // chatJid -> { rawMsg, ts }
    };
    if (runtime.starting) return;
    if (!runtime.processedMessageIds) runtime.processedMessageIds = new Set();
    if (!runtime.sentMessageStore) runtime.sentMessageStore = new Map();
    if (!runtime.chatQueues) runtime.chatQueues = new Map();
    runtime.stopped = false;
    runtime.qrPaused = false;
    runtime.starting = true;
    runtime.lastAttemptAt = Date.now();
    runtime.label = label || runtime.label;
    runtime.pairingPhone = pairingPhone || '';
    this.sessions.set(id, runtime);

    const baileyLogger = pino({ level: 'error' });
    let authBundle = runtime.authBundle;
    let version;
    try {
      if (!authBundle) {
        const rawAuth = this.useRemoteAuth
          ? await useSupabaseAuthState(id)
          : await useMultiFileAuthState(path.join(config.authDir, id));
        authBundle = {
          creds: rawAuth.state.creds,
          // useSupabaseAuthState possède déjà un cache mémoire complet synchrone (0ms) ;
          // éviter makeCacheableSignalKeyStore élimine les délais async superflus et le cache de suppressions null
          cacheableKeys: this.useRemoteAuth
            ? rawAuth.state.keys
            : makeCacheableSignalKeyStore(rawAuth.state.keys, baileyLogger),
          saveCreds: rawAuth.saveCreds,
          flushPendingWrites:
            typeof rawAuth.flushPendingWrites === 'function'
              ? rawAuth.flushPendingWrites
              : async () => {},
          clearState:
            typeof rawAuth.clearState === 'function'
              ? rawAuth.clearState
              : async () => {
                  await fs.rm(path.join(config.authDir, id), { recursive: true, force: true });
                },
        };
        runtime.authBundle = authBundle;
      }
      runtime.clearState = authBundle.clearState;
      version = await resolveBaileysVersion();
    } catch (err) {
      runtime.starting = false;
      throw err;
    }

    // Ferme proprement l'ancien socket AVANT d'ouvrir le nouveau pour éviter tout conflit connectionReplaced / badSession
    if (runtime.sock) {
      const oldSock = runtime.sock;
      runtime.sock = null;
      try {
        oldSock.ev.removeAllListeners();
        oldSock.ws?.close?.();
        oldSock.end?.(undefined);
      } catch {}
    }

    const sock = makeWASocket({
      version,
      auth: {
        creds: authBundle.creds,
        keys: authBundle.cacheableKeys,
      },
      logger: baileyLogger,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      keepAliveIntervalMs: 25_000,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      retryRequestDelayMs: 150,
      // Évite un appel réseau groupMetadata bloquant sur CHAQUE sock.sendMessage de groupe dans Baileys !
      cachedGroupMetadata: async (jid) => runtime.groupNameCache.get(jid)?.raw,
      getMessage: async (key) => {
        if (!key?.id) return undefined;
        return runtime.sentMessageStore.get(key.id) || undefined;
      },
      // Dans Baileys 6.7.16, Browsers.ubuntu('Chrome') est le profil standard le plus fiable pour l'appairage par code
  browser: ['Ubuntu', 'Chrome', '22.04.4'],
    });
    runtime.sock = sock;
    runtime.starting = false;

    const sendMessage = async (jid, text, mentions = []) => {
      try {
        const sent = await sock.sendMessage(jid, {
          text,
          ...(mentions.length > 0 ? { mentions } : {}),
        });
        if (sent?.key?.id) {
          runtime.sentBotMessageIds.add(sent.key.id);
          if (sent.message) {
            runtime.sentMessageStore.set(sent.key.id, sent.message);
            if (runtime.sentMessageStore.size > 500) {
              const oldestKey = runtime.sentMessageStore.keys().next().value;
              runtime.sentMessageStore.delete(oldestKey);
            }
          }
          if (runtime.sentBotMessageIds.size > 500) {
            const first = runtime.sentBotMessageIds.values().next().value;
            runtime.sentBotMessageIds.delete(first);
          }
        }
        runtime.lastTxAt = Date.now();
        this.logEvent(`[${runtime.label}] TX OK -> ${jid}`);
        return sent;
      } catch (err) {
        runtime.lastTxErrAt = Date.now();
        runtime.lastTxErrMsg = String(err?.message || err).slice(0, 80);
        this.logEvent(`[${runtime.label}] TX ERR -> ${jid}: ${err?.message || err}`);
        throw err;
      }
    };

    // Non-bloquant : envoie l'emoji de réaction en parallèle sans retarder le message texte de Yuri
    const reactMessage = async (jid, messageKey, emoji) => {
      if (!messageKey) return;
      sock
        .sendMessage(jid, {
          react: { text: emoji, key: messageKey },
        })
        .catch((err) => {
          console.warn(`[${runtime.label}] Erreur réaction ${emoji}:`, err?.message || err);
        });
    };

    const sendSticker = async (jid, webpBuffer) => {
      if (!webpBuffer) return false;
      try {
        const sent = await sock.sendMessage(jid, { sticker: webpBuffer });
        if (sent?.key?.id) {
          runtime.sentBotMessageIds.add(sent.key.id);
        }
        runtime.lastTxAt = Date.now();
        this.logEvent(`[${runtime.label}] TX STICKER OK -> ${jid}`);
        return true;
      } catch (err) {
        this.logEvent(`[${runtime.label}] TX STICKER ERR -> ${jid}: ${err?.message || err}`);
        console.warn(`[${runtime.label}] Erreur envoi sticker:`, err?.message || err);
        return false;
      }
    };

    const downloadStickerFromMessage = async (msg, chatJid) => {
      // 1. Sticker cité en réponse ("Répondre" sur un sticker)
      const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      const quotedSticker =
        quoted?.stickerMessage ||
        quoted?.ephemeralMessage?.message?.stickerMessage ||
        null;

      if (quotedSticker) {
        const fakeMsg = {
          key: {
            remoteJid: chatJid,
            id: msg.message?.extendedTextMessage?.contextInfo?.stanzaId || msg.key.id,
          },
          message: { stickerMessage: quotedSticker },
        };
        return downloadMediaMessage(fakeMsg, 'buffer', {}, { logger: baileyLogger, reuploadRequest: sock.updateMediaMessage });
      }

      // 2. Dernier sticker reçu dans cette discussion (< 3 minutes)
      const recent = runtime.lastStickerByChat.get(chatJid);
      if (recent && Date.now() - recent.ts < 3 * 60 * 1000) {
        return downloadMediaMessage(recent.rawMsg, 'buffer', {}, { logger: baileyLogger, reuploadRequest: sock.updateMediaMessage });
      }

      return null;
    };

    const refreshGroupMetadata = async (chatJid) => {
      const metadata = await sock.groupMetadata(chatJid);
      const info = {
        name: metadata?.subject || 'Groupe WhatsApp',
        participants: Array.isArray(metadata?.participants) ? metadata.participants : [],
        raw: metadata || undefined,
        ts: Date.now(),
      };
      runtime.groupNameCache.set(chatJid, info);
      return info;
    };

    const resolveGroupInfo = async (chatJid) => {
      if (!chatJid.endsWith('@g.us')) return { name: 'Discussion privée', participants: [] };
      const cached = runtime.groupNameCache.get(chatJid);
      if (cached) {
        // Stale-while-revalidate : répond en 0ms et rafraîchit en arrière-plan après 30 min
        if (Date.now() - (cached.ts || 0) >= 30 * 60 * 1000) {
          refreshGroupMetadata(chatJid).catch(() => {});
        }
        return cached;
      }
      try {
        return await refreshGroupMetadata(chatJid);
      } catch {
        return { name: 'Groupe WhatsApp', participants: [] };
      }
    };

    const deleteMessage = async (jid, messageKey) => {
      if (!messageKey) return false;
      try {
        await sock.sendMessage(jid, { delete: messageKey });
        return true;
      } catch (err) {
        console.warn(`[${runtime.label}] Erreur suppression message:`, err?.message || err);
        return false;
      }
    };

    if (!runtime.gameManager) {
      runtime.gameManager = new GameManager(sendMessage, reactMessage, sendSticker, deleteMessage);
    } else {
      runtime.gameManager.setTransport(sendMessage, reactMessage, sendSticker, deleteMessage);
    }
    const gameManager = runtime.gameManager;

    sock.ev.on('creds.update', authBundle.saveCreds);

    sock.ev.on('connection.update', async (update) => {
      if (runtime.stopped || runtime.sock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        // Appairage par numéro de téléphone (code à 8 chiffres) : attend que le handshake Noise soit prêt (`qr` émis)
        if (runtime.pairingPhone && !authBundle.creds?.registered) {
          if (!runtime.pairingCodeRequested) {
            runtime.pairingCodeRequested = true;
            try {
              const code = await sock.requestPairingCode(runtime.pairingPhone);
              runtime.pairingCode = code;
              this.logEvent(`[${runtime.label}] Code d'appairage généré pour +${runtime.pairingPhone}`);
              console.log(`\n🔐 [${runtime.label}] Code d'appairage WhatsApp : ${code}\n`);
            } catch (err) {
              runtime.pairingCodeRequested = false;
              this.logEvent(`[${runtime.label}] Erreur code d'appairage : ${err?.message || err}`);
            }
          }
          return;
        }

        // Dans Baileys 6.7.16, l'appairage QR remplit `creds.me.id` (et laisse `creds.registered` à false).
        // Baileys n'émet `qr` QUE si `!creds.me` ; si `me.id` était présent, on recharge proprement depuis Supabase.
        if (authBundle.creds?.me?.id || authBundle.creds?.registered) {
          this.logEvent(`[${runtime.label}] QR inattendu sur session enregistrée -> reconnexion propre…`);
          try {
            sock.ev.removeAllListeners();
            sock.end?.(undefined);
          } catch {}
          runtime.authBundle = null; // Force une relecture propre depuis Supabase
          this.scheduleReconnect(runtime, 4000);
          return;
        }
        runtime.qr = qr;
        runtime.connected = false;
        console.log(`\n📱 [${runtime.label}] Scanne ce QR code avec WhatsApp :\n`);
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'close') {
        runtime.connected = false;
        const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;
        const isReplaced = statusCode === DisconnectReason.connectionReplaced;
        const isBadSession = statusCode === DisconnectReason.badSession;
        const isPendingPairingCode = Boolean(
          runtime.pairingPhone && !authBundle.creds?.registered
        );
        const isRegistered =
          !isPendingPairingCode && Boolean(authBundle.creds?.me?.id || authBundle.creds?.registered);

        // Si la session n'est PAS encore appairée (attente de scan QR), ne boucle JAMAIS 24h/24 sur code=408 !
        if (!isRegistered && !isLoggedOut) {
          runtime.qr = null;
          runtime.qrCycles = (runtime.qrCycles || 0) + 1;
          if (statusCode === 405) {
            // En cas de rejet de version (405), force le fallback WhatsApp Web le plus récent
            cachedWaVersion = [...FALLBACK_WA_VERSION];
            cachedWaVersionAt = Date.now();
          }
          if (runtime.qrCycles >= MAX_UNPAIRED_QR_CYCLES || this.hasConnectedDevice()) {
            runtime.qrPaused = true;
            this.logEvent(
              `[${runtime.label}] QR non scanné (${runtime.qrCycles}/${MAX_UNPAIRED_QR_CYCLES}, code=${statusCode ?? '?'}) -> mise en veille anti-spam (clique sur Rescanner)`
            );
            return;
          }
          this.logEvent(
            `[${runtime.label}] renouvellement QR (${runtime.qrCycles}/${MAX_UNPAIRED_QR_CYCLES}, code=${statusCode ?? '?'}) dans 4s…`
          );
          this.scheduleReconnect(runtime, 4000);
          return;
        }

        if (!isLoggedOut) {
          runtime.loggedOutCount = 0;
          if (isBadSession) {
            runtime.badSessionCount = (runtime.badSessionCount || 0) + 1;
            // Garde le cache Signal mémoire sur les 2 premiers code=500 ; ne recharge depuis Supabase qu'au 3e échec consécutif
            if (runtime.badSessionCount >= 3) {
              await authBundle.flushPendingWrites?.().catch(() => {});
              runtime.authBundle = null;
              runtime.badSessionCount = 0;
            }
          } else {
            runtime.badSessionCount = 0;
          }
          const delayMs = isReplaced ? 25_000 : isBadSession ? 5000 : 3000;
          this.logEvent(
            `[${runtime.label}] close code=${statusCode ?? '?'} reconnect=true (${Math.round(delayMs / 1000)}s)`
          );
          this.scheduleReconnect(runtime, delayMs);
        } else {
          runtime.loggedOutCount = (runtime.loggedOutCount || 0) + 1;
          // Triple vérification : sur les 2 premiers codes 401, recharge depuis Supabase avant d'effacer définitivement
          if (runtime.loggedOutCount < 3 && this.useRemoteAuth && isRegistered) {
            this.logEvent(
              `[${runtime.label}] code=401 reçu (${runtime.loggedOutCount}/3) -> vérification Supabase avant reset…`
            );
            await authBundle.flushPendingWrites?.().catch(() => {});
            runtime.authBundle = null;
            this.scheduleReconnect(runtime, 6000);
            return;
          }
          runtime.loggedOutCount = 0;
          runtime.qr = null;
          runtime.phoneNumber = null;
          runtime.authBundle = null;
          this.logEvent(`[${runtime.label}] session révoquée depuis WhatsApp (401 confirmé), reset pour nouveau QR`);
          runtime.clearState?.()
            .then(() => {
              if (!runtime.stopped) {
                runtime.qrCycles = 0;
                runtime.qrPaused = false;
                this.scheduleReconnect(runtime, 3000);
              }
            })
            .catch((err) => console.error(`[${runtime.label}] Erreur clearState:`, err.message));
        }
      } else if (connection === 'open') {
        runtime.connected = true;
        runtime.failCount = 0;
        runtime.badSessionCount = 0;
        runtime.loggedOutCount = 0;
        runtime.qrCycles = 0;
        runtime.qrPaused = false;
        runtime.qr = null;
        runtime.pairingCode = null;
        runtime.connectedAt = Date.now();
        runtime.lastPreKeyCheckAt = Date.now();
        runtime.cipherFailStreak = 0;
        runtime.phoneNumber = sock.user?.id?.split(':')[0]?.split('@')[0] || null;
        this.logEvent(`[${runtime.label}] OPEN (${runtime.phoneNumber || 'OK'})`);

        // Préchauffe en arrière-plan les métadonnées de tous les groupes pour 0ms de latence au 1er message
        sock
          .groupFetchAllParticipating()
          .then((groups) => {
            const nowTs = Date.now();
            for (const [gJid, meta] of Object.entries(groups || {})) {
              if (gJid.endsWith('@g.us') && meta) {
                runtime.groupNameCache.set(gJid, {
                  name: meta.subject || 'Groupe WhatsApp',
                  participants: Array.isArray(meta.participants) ? meta.participants : [],
                  raw: meta,
                  ts: nowTs,
                });
              }
            }
          })
          .catch(() => {});

        // Met automatiquement en veille tout autre appareil fantôme non appairé pour protéger la session active !
        for (const other of this.sessions.values()) {
          if (other.id === runtime.id || other.connected || other.stopped || other.qrPaused) continue;
          const otherRegistered = Boolean(
            other.authBundle?.creds?.me?.id || other.authBundle?.creds?.registered
          );
          if (!otherRegistered) {
            other.qrPaused = true;
            other.qr = null;
            if (other.reconnectTimer) {
              clearTimeout(other.reconnectTimer);
              other.reconnectTimer = null;
            }
            try {
              other.sock?.ev?.removeAllListeners();
              other.sock?.ws?.close?.();
              other.sock?.end?.(undefined);
            } catch {}
            this.logEvent(`[${other.label}] appareil non appairé mis en veille (session principale active)`);
          }
        }
      }
    });

    const enqueueForChat = (targetChat, fn) => {
      const prev = runtime.chatQueues.get(targetChat) || Promise.resolve();
      const runWithTimeout = () => {
        let timer = null;
        return Promise.race([
          fn(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Timeout traitement groupe (${targetChat})`)), 25_000);
            timer.unref?.();
          }),
        ]).finally(() => {
          if (timer) clearTimeout(timer);
        });
      };
      const next = prev
        .then(runWithTimeout)
        .catch((err) => {
          this.logEvent(`[${runtime.label}] ERR: ${err?.message || err}`);
          console.error(`[${runtime.label}] Erreur traitement message :`, err);
        })
        .finally(() => {
          if (runtime.chatQueues.get(targetChat) === next) {
            runtime.chatQueues.delete(targetChat);
          }
        });
      runtime.chatQueues.set(targetChat, next);
      return next;
    };

    const processIncomingMessage = async (msg, { allowRedelivered = false } = {}) => {
      try {
        if (!msg?.key?.remoteJid) return;
        if (!msg.message) {
          this.logEvent(`[${runtime.label}] msg sans contenu (stub=${msg.messageStubType ?? 'none'})`);
          // StubType 2 === CIPHERTEXT (échec de déchiffrement Signal) : Baileys envoie déjà un retry receipt,
          // mais si 6 messages d'affilée échouent sans aucun message lisible, on recycle le socket proprement (sans effacer l'appairage !)
          if (msg.messageStubType === 2) {
            runtime.cipherFailStreak = (runtime.cipherFailStreak || 0) + 1;
            if (msg.key.remoteJid?.endsWith('@g.us')) {
              authBundle.cacheableKeys.set?.({ 'sender-key-memory': { [msg.key.remoteJid]: null } }).catch?.(() => {});
            }
            if (runtime.cipherFailStreak >= 6 && !runtime.reconnectTimer) {
              runtime.cipherFailStreak = 0;
              this.logEvent(`[${runtime.label}] auto-heal: 6 CIPHERTEXT consécutifs -> recyclage propre du socket Signal…`);
              await authBundle.flushPendingWrites?.().catch(() => {});
              try {
                sock.ev.removeAllListeners();
                sock.ws?.close?.();
                sock.end?.(undefined);
              } catch {}
              runtime.connected = false;
              this.scheduleReconnect(runtime, 1500);
            }
          }
          return;
        }
        runtime.cipherFailStreak = 0;
        if (msg.key.remoteJid === 'status@broadcast') return;
        if (msg.key.id && runtime.sentBotMessageIds.has(msg.key.id)) return;

        const isEdited = Boolean(
          msg.message?.editedMessage || msg.message?.protocolMessage?.editedMessage
        );
        if (msg.key.id && !isEdited && runtime.processedMessageIds.has(msg.key.id)) {
          return;
        }

        const chatJid = msg.key.remoteJid;
        const isGroup = chatJid.endsWith('@g.us');
        if (!isGroup && !config.allowPrivateChat) return;

        // Mémorise automatiquement le dernier sticker envoyé dans la discussion (pour !savesticker)
        const directSticker =
          msg.message?.stickerMessage ||
          msg.message?.ephemeralMessage?.message?.stickerMessage;
        if (directSticker) {
          runtime.lastStickerByChat.set(chatJid, { rawMsg: msg, ts: Date.now() });
          if (msg.key.id) runtime.processedMessageIds.add(msg.key.id);
          return;
        }

        const text = extractMessageText(msg.message);
        const msgKeys = Object.keys(msg.message).join(',');
        if (!text) {
          this.logEvent(`[${runtime.label}] non-texte (${msgKeys}) dans ${chatJid}`);
          return;
        }

        if (msg.key.id) {
          runtime.processedMessageIds.add(msg.key.id);
          if (runtime.processedMessageIds.size > 1000) {
            const oldest = runtime.processedMessageIds.values().next().value;
            runtime.processedMessageIds.delete(oldest);
          }
        }

        runtime.lastRxAt = Date.now();
        const tag = allowRedelivered ? 'RX-RETRY' : 'RX';
        this.logEvent(
          `[${runtime.label}] ${tag} (${isGroup ? 'grp' : 'dm'}, fromMe=${Boolean(msg.key.fromMe)}): "${text.slice(0, 40)}"`
        );

        const senderJid = isGroup
          ? msg.key.participant || sock.user?.id
          : msg.key.fromMe
            ? sock.user?.id
            : chatJid;

        const normalizedSenderJid = (senderJid || '').replace(/:\d+@/, '@');
        const groupInfo = await resolveGroupInfo(chatJid);
        const groupName = groupInfo.name;

        // Résout le numéro réel depuis metadata.participants si WhatsApp envoie un @lid
        let resolvedAlt = msg.key.participantAlt || (msg.key.fromMe ? sock.user?.id : '') || '';
        if (!resolvedAlt && isGroup && normalizedSenderJid.endsWith('@lid')) {
          const match = groupInfo.participants.find(
            (p) =>
              (p.lid && p.lid.replace(/:\d+@/, '@') === normalizedSenderJid) ||
              (p.id && p.id.replace(/:\d+@/, '@') === normalizedSenderJid)
          );
          if (match) {
            resolvedAlt = match.phoneNumber || (match.id?.endsWith('@s.whatsapp.net') ? match.id : '') || '';
          }
        }
        const senderAltJid = String(resolvedAlt).replace(/:\d+@/, '@');
        const senderName = msg.pushName || normalizedSenderJid.split('@')[0];
        const mentionedJids = (
          msg.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
          msg.message?.ephemeralMessage?.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
          []
        ).map((j) => j.replace(/:\d+@/, '@'));

        await enqueueForChat(chatJid, () =>
          handleIncomingMessage({
            chatJid,
            groupName,
            senderJid: normalizedSenderJid,
            senderAltJid,
            senderName,
            text,
            mentionedJids,
            messageKey: msg.key,
            gameManager,
            sendMessage,
            sendSticker,
            getStickerBuffer: () => downloadStickerFromMessage(msg, chatJid),
          })
        );
      } catch (err) {
        this.logEvent(`[${runtime.label}] ERR: ${err?.message || err}`);
        console.error(`[${runtime.label}] Erreur traitement message :`, err);
      }
    };

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (runtime.stopped) return;
      if (type !== 'notify' && type !== 'append') return;

      // Trie par timestamp croissant pour traiter strictement le VRAI 1er joueur en premier
      const ordered = [...messages].sort((a, b) => {
        const ta = Number(a?.messageTimestamp?.low ?? a?.messageTimestamp ?? 0);
        const tb = Number(b?.messageTimestamp?.low ?? b?.messageTimestamp ?? 0);
        return ta - tb;
      });

      const nowSec = Math.floor(Date.now() / 1000);
      for (const msg of ordered) {
        // Pour type === 'append' (messages re-déchiffrés après retry Signal), accepte les messages récents (< 180s)
        if (type === 'append') {
          const ts = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0);
          if (!ts || nowSec - ts > 180) continue;
        }
        await processIncomingMessage(msg, { allowRedelivered: type === 'append' });
      }
    });

    // Rattrape les messages qui ont échoué au 1er déchiffrement Signal et arrivent ensuite via messages.update
    sock.ev.on('messages.update', async (updates) => {
      if (runtime.stopped) return;
      for (const item of updates || []) {
        if (item?.update?.message && item?.key) {
          await processIncomingMessage(
            { key: item.key, message: item.update.message, pushName: item.update.pushName },
            { allowRedelivered: true }
          );
        }
      }
    });
  }

  async resetSession(id) {
    const runtime = this.sessions.get(id);
    if (!runtime) return;

    runtime.stopped = true;
    runtime.connected = false;
    runtime.qr = null;
    runtime.qrPaused = false;
    runtime.qrCycles = 0;
    runtime.pairingCode = null;
    runtime.pairingCodeRequested = false;
    runtime.phoneNumber = null;
    runtime.authBundle = null;
    runtime.failCount = 0;
    runtime.badSessionCount = 0;
    runtime.loggedOutCount = 0;
    if (runtime.reconnectTimer) {
      clearTimeout(runtime.reconnectTimer);
      runtime.reconnectTimer = null;
    }

    try {
      runtime.sock?.ev?.removeAllListeners();
      runtime.sock?.ws?.close?.();
      runtime.sock?.end?.(undefined);
    } catch {}
    runtime.sock = null;

    await runtime.clearState?.();
    // Réactive explicitement runtime.stopped = false pour permettre la génération immédiate du nouveau QR !
    runtime.stopped = false;
    this.logEvent(`[${runtime.label}] reset manuel -> génération d'un nouveau QR code…`);
    this.scheduleReconnect(runtime, 800);
  }

  async deleteSession(id) {
    const runtime = this.sessions.get(id);
    if (runtime) {
      runtime.stopped = true;
      runtime.authBundle = null;
      if (runtime.reconnectTimer) {
        clearTimeout(runtime.reconnectTimer);
        runtime.reconnectTimer = null;
      }
      try {
        runtime.sock?.ev?.removeAllListeners();
        runtime.sock?.ws?.close?.();
        runtime.sock?.end?.(undefined);
      } catch {}
      await runtime.clearState?.();
      this.sessions.delete(id);
    }
    if (this.useRemoteAuth) {
      await deleteSessionRecord(id);
    }
  }

  async shutdownAll() {
    if (this.bufferUnstickTimer) {
      clearInterval(this.bufferUnstickTimer);
      this.bufferUnstickTimer = null;
    }
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    const flushPromises = [];
    for (const runtime of this.sessions.values()) {
      runtime.stopped = true;
      runtime.connected = false;
      if (runtime.reconnectTimer) {
        clearTimeout(runtime.reconnectTimer);
        runtime.reconnectTimer = null;
      }
      if (typeof runtime.authBundle?.flushPendingWrites === 'function') {
        flushPromises.push(runtime.authBundle.flushPendingWrites().catch(() => {}));
      }
    }
    if (flushPromises.length > 0) {
      await Promise.race([
        Promise.all(flushPromises),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }
    for (const runtime of this.sessions.values()) {
      try {
        runtime.sock?.ev?.removeAllListeners();
        runtime.sock?.ws?.close?.();
        runtime.sock?.end?.(undefined);
      } catch {}
    }
  }

  hasConnectedDevice() {
    return [...this.sessions.values()].some((s) => s.connected && s.sock && !s.stopped);
  }

  /**
   * Récupère tous les groupes WhatsApp dans lesquels Yuri est actuellement membre.
   */
  async getAllParticipatingGroupJids() {
    const runtime = [...this.sessions.values()].find((s) => s.connected && s.sock && !s.stopped);
    if (!runtime) return [];
    try {
      const groups = await runtime.sock.groupFetchAllParticipating();
      return Object.keys(groups || {}).filter((jid) => jid.endsWith('@g.us'));
    } catch {
      return [];
    }
  }

  /**
   * Envoie une annonce globale dans un groupe en taguant TOUS les membres (@tous).
   */
  async broadcastToGroupAll(groupJid, text) {
    const runtime = [...this.sessions.values()].find((s) => s.connected && s.sock && !s.stopped);
    if (!runtime || !groupJid?.endsWith('@g.us')) return false;

    let mentions = [];
    try {
      const metadata = await runtime.sock.groupMetadata(groupJid);
      if (Array.isArray(metadata?.participants)) {
        mentions = metadata.participants
          .map((p) => p.id)
          .filter(Boolean);
      }
    } catch {
      // Continue même si groupMetadata échoue
    }

    const fullText = `@tous\n\n${text}`;
    const sent = await runtime.sock.sendMessage(groupJid, {
      text: fullText,
      ...(mentions.length > 0 ? { mentions } : {}),
    });
    if (sent?.key?.id) {
      runtime.sentBotMessageIds.add(sent.key.id);
    }
    this.logEvent(`[${runtime.label}] BROADCAST @tous -> ${groupJid} (${mentions.length} membres)`);
    return true;
  }

  /**
   * Lance automatiquement un jeu officiel du Tournoi Hebdomadaire dans un groupe (si aucune partie en cours).
   */
  async autoStartTournamentGame(
    groupJid,
    autoGame,
    autoArgs = [],
    { prefer1v1Duels = false, phaseLabel = '' } = {}
  ) {
    const runtime = [...this.sessions.values()].find((s) => s.connected && s.sock && !s.stopped);
    if (!runtime?.gameManager || !groupJid?.endsWith('@g.us')) return false;
    if (runtime.gameManager.hasActiveGame(groupJid)) return false;

    let groupName = 'Groupe WhatsApp';
    try {
      const metadata = await runtime.sock.groupMetadata(groupJid);
      if (metadata?.subject) groupName = metadata.subject;
    } catch {}

    const gm = runtime.gameManager;

    if (prefer1v1Duels) {
      const competitors = await scoreRepository.getWeeklyDuelCompetitors(groupJid).catch(() => []);
      if (competitors.length >= 2) {
        const duelMode = autoGame === 'calcul' ? 'calcul' : 'quiz';
        await gm.startWeeklyDuels(groupJid, groupName, competitors, {
          mode: duelMode,
          phaseLabel,
        });
        return true;
      }
    }

    const pickSurpriseTopic = () =>
      SURPRISE_AI_TOPICS[Math.floor(Math.random() * SURPRISE_AI_TOPICS.length)];

    if (autoGame === 'quiz') {
      await gm.startQuiz(groupJid, groupName, autoArgs);
    } else if (autoGame === 'quizia_surprise') {
      const topic = pickSurpriseTopic();
      await gm.startAiQuiz(groupJid, groupName, [...topic.split(' '), ...(autoArgs || ['10'])]);
    } else if (autoGame === 'devinette_ai') {
      const topic = pickSurpriseTopic();
      await gm.startRiddle(groupJid, groupName, [...topic.split(' '), ...(autoArgs || ['6'])]);
    } else if (autoGame === 'devinette') {
      await gm.startRiddle(groupJid, groupName, autoArgs);
    } else if (autoGame === 'calcul') {
      await gm.startMath(groupJid, groupName, autoArgs);
    } else if (autoGame === 'anagramme') {
      await gm.startAnagram(groupJid, groupName, autoArgs);
    } else if (autoGame === 'infiltre') {
      await gm.startInfiltre(groupJid, groupName, null, config.botName);
    } else if (autoGame === 'loupgarou') {
      await gm.startWerewolf(groupJid, groupName, null, config.botName);
    } else {
      await gm.startQuiz(groupJid, groupName, ['8']);
    }
    return true;
  }

  /**
   * Publie automatiquement le Défi Quotidien dans un groupe actif (si aucune partie n'est en cours).
   */
  async autoPublishDailyChallenge(groupJid, { silentWarmOnly = false } = {}) {
    const runtime = [...this.sessions.values()].find((s) => s.connected && s.sock && !s.stopped);
    if (!runtime?.gameManager || !groupJid?.endsWith('@g.us')) return false;

    let groupName = 'Groupe WhatsApp';
    try {
      const metadata = await runtime.sock.groupMetadata(groupJid);
      if (metadata?.subject) groupName = metadata.subject;
    } catch {}

    if (silentWarmOnly) {
      await runtime.gameManager.warmDailyChallengeSession(groupJid, groupName);
      return true;
    }

    if (runtime.gameManager.hasActiveGame(groupJid)) return false;
    return runtime.gameManager.startDailyChallenge(groupJid, groupName, { isAutoBroadcast: true });
  }

  /**
   * Lance automatiquement la Grande Finale Mensuelle des 4 Champions Hebdo dans un groupe du tournoi.
   */
  async autoStartMonthlyChampionsFinale(groupJid, competitors = [], seasonName = '') {
    const runtime = [...this.sessions.values()].find((s) => s.connected && s.sock && !s.stopped);
    if (!runtime?.gameManager || !groupJid?.endsWith('@g.us')) return false;
    if (runtime.gameManager.hasActiveGame(groupJid)) return false;

    let groupName = 'Groupe WhatsApp';
    try {
      const metadata = await runtime.sock.groupMetadata(groupJid);
      if (metadata?.subject) groupName = metadata.subject;
    } catch {}

    return runtime.gameManager.startMonthlyChampionsFinale(groupJid, groupName, competitors, {
      mode: 'quiz',
      seasonName,
    });
  }
}
