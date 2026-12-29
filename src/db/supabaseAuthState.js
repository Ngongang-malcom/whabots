import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

// Limites sûres pour éviter toute erreur HTTP 414 URI Too Long / 400 PostgREST sur .in('key', ...)
const SELECT_IN_CHUNK_SIZE = 60;
const DELETE_IN_CHUNK_SIZE = 60;
const UPSERT_CHUNK_SIZE = 80;
const PRELOAD_PAGE_SIZE = 500;

function getSupabaseClient() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function reviveKeyValue(type, raw) {
  if (raw === undefined || raw === null) return null;
  let value = JSON.parse(JSON.stringify(raw), BufferJSON.reviver);
  if (type === 'app-state-sync-key' && value) {
    value = proto.Message.AppStateSyncKeyData.fromObject(value);
  }
  return value;
}

async function withRetry(label, fn, maxAttempts = 5) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const delay = Math.min(8000, 400 * Math.pow(2, attempt - 1));
        console.warn(
          `⚠️ Supabase (${label}) tentative ${attempt}/${maxAttempts} échouée (${err?.message || err}) — nouvel essai dans ${delay}ms…`
        );
        await sleep(delay);
      }
    }
  }
  throw lastErr;
}

/**
 * Liste les appareils WhatsApp enregistrés dans Supabase (avec retry : ne retourne JAMAIS [] sur une erreur réseau).
 */
export async function listSavedSessions() {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  return withRetry('listSavedSessions', async () => {
    const { data, error } = await supabase
      .from('whatsapp_sessions')
      .select('id, label, pairing_phone, created_at')
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(error.message);
    }
    return data || [];
  });
}

export async function saveSessionRecord({ id, label, pairingPhone = null }) {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const { error } = await supabase
    .from('whatsapp_sessions')
    .upsert(
      { id, label: label || id, pairing_phone: pairingPhone || null },
      { onConflict: 'id' }
    );
  if (error) {
    console.error('Erreur Supabase (saveSessionRecord):', error.message);
  }
}

export async function deleteSessionRecord(id) {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  await Promise.all([
    supabase.from('whatsapp_auth').delete().like('key', `${id}::%`),
    supabase.from('whatsapp_sessions').delete().eq('id', id),
  ]);
}

/**
 * Stocke la session Baileys (creds + keys Signal) dans Supabase (`public.whatsapp_auth`)
 * avec :
 * 1) Préchargement paginé en mémoire au démarrage (0ms de latence et zéro course Signal en groupe)
 * 2) Découpage systématique par paquets (60/80 clés) pour ne JAMAIS dépasser la limite d'URL PostgREST (414 URI Too Long)
 * 3) File d'écriture séquentielle + AuthGuard contre tout écrasement accidentel de creds appairés.
 */
export async function useSupabaseAuthState(sessionId = 'default') {
  const supabase = getSupabaseClient();
  const prefix = `${sessionId}::`;
  let cleared = false;

  // Cache mémoire complet des clés Signal de cette session : fullKey -> raw serialized JSON (ou null si supprimée)
  const keyCache = new Map();
  let preloadComplete = false;

  // IMPORTANT : Sur erreur réseau Supabase, readData LÈVE une exception après 5 tentatives
  // (ne retourne JAMAIS null sur erreur réseau, sinon initAuthCreds() écraserait la vraie session !)
  const readData = async (key) => {
    return withRetry(`readData ${prefix}${key}`, async () => {
      const { data, error } = await supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', `${prefix}${key}`)
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      if (!data) return null;
      return JSON.parse(JSON.stringify(data.value), BufferJSON.reviver);
    });
  };

  const writeData = async (key, value) => {
    const serialized = JSON.parse(JSON.stringify(value, BufferJSON.replacer));
    await withRetry(`writeData ${prefix}${key}`, async () => {
      const { error } = await supabase
        .from('whatsapp_auth')
        .upsert({ key: `${prefix}${key}`, value: serialized }, { onConflict: 'key' });

      if (error) {
        throw new Error(error.message);
      }
    }, 4);
  };

  // Précharge toutes les clés Signal existantes par pages de 500 lignes (sans URL longue !)
  const preloadAllSessionKeys = async () => {
    let from = 0;
    while (true) {
      const to = from + PRELOAD_PAGE_SIZE - 1;
      const rows = await withRetry(`preload ${prefix} [${from}..${to}]`, async () => {
        const { data, error } = await supabase
          .from('whatsapp_auth')
          .select('key, value')
          .like('key', `${prefix}%`)
          .order('key', { ascending: true })
          .range(from, to);
        if (error) throw new Error(error.message);
        return data || [];
      }, 4);

      for (const row of rows) {
        if (row.key !== `${prefix}creds`) {
          keyCache.set(row.key, row.value);
        }
      }
      if (rows.length < PRELOAD_PAGE_SIZE) break;
      from += PRELOAD_PAGE_SIZE;
    }
    preloadComplete = true;
  };

  const existingCreds = await readData('creds');
  await preloadAllSessionKeys();

  const creds = existingCreds || initAuthCreds();
  let hadRegisteredCreds = Boolean(existingCreds && (existingCreds.registered || existingCreds.me?.id));
  let credsSaveChain = Promise.resolve();
  let keysWriteChain = Promise.resolve();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result = {};
          if (!ids || ids.length === 0 || cleared) return result;

          const missingIds = [];
          for (const id of ids) {
            const fullKey = `${prefix}${type}-${id}`;
            if (keyCache.has(fullKey)) {
              const cachedRaw = keyCache.get(fullKey);
              if (cachedRaw !== null && cachedRaw !== undefined) {
                result[id] = reviveKeyValue(type, cachedRaw);
              }
            } else if (!preloadComplete) {
              missingIds.push(id);
            }
          }

          // Fallback par petits paquets de 60 clés max si une clé n'était pas en cache
          if (missingIds.length > 0) {
            const chunks = chunkArray(missingIds, SELECT_IN_CHUNK_SIZE);
            for (const idChunk of chunks) {
              const fullKeys = idChunk.map((id) => `${prefix}${type}-${id}`);
              try {
                const rows = await withRetry(`keys.get ${type}`, async () => {
                  const res = await supabase
                    .from('whatsapp_auth')
                    .select('key, value')
                    .in('key', fullKeys);
                  if (res.error) throw new Error(res.error.message);
                  return res.data || [];
                }, 3);

                const foundSet = new Set();
                for (const row of rows) {
                  keyCache.set(row.key, row.value);
                  foundSet.add(row.key);
                }
                for (const id of idChunk) {
                  const fk = `${prefix}${type}-${id}`;
                  if (!foundSet.has(fk)) {
                    keyCache.set(fk, null);
                  } else {
                    const raw = keyCache.get(fk);
                    if (raw !== null && raw !== undefined) {
                      result[id] = reviveKeyValue(type, raw);
                    }
                  }
                }
              } catch (err) {
                console.error(`Erreur Supabase (keys.get ${type}):`, err?.message || err);
              }
            }
          }

          return result;
        },
        set: async (data) => {
          if (cleared || !data) return;
          const toUpsert = [];
          const toDelete = [];

          // 1. Mise à jour SYNCHRONE immédiate du cache mémoire pour éviter toute désynchronisation Signal
          for (const category of Object.keys(data)) {
            const entries = data[category];
            if (!entries) continue;
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              const fullKey = `${prefix}${category}-${id}`;
              if (value) {
                const serialized = JSON.parse(JSON.stringify(value, BufferJSON.replacer));
                keyCache.set(fullKey, serialized);
                toUpsert.push({ key: fullKey, value: serialized });
              } else {
                keyCache.set(fullKey, null);
                toDelete.push(fullKey);
              }
            }
          }

          if (toUpsert.length === 0 && toDelete.length === 0) return;

          // 2. Persistance séquentielle en arrière-plan par petits paquets dans Supabase.
          // IMPORTANT : Ne PAS "await keysWriteChain" ici ! Baileys 6.7.16 (addTransactionCapability)
          // n'utilise pas de mutex entre transactions concurrentes : si state.set() attend le réseau
          // (300ms-2s), toute transaction Signal concurrente (decrypt/sendMessage) écrit dans `mutations`
          // qui est aussitôt écrasé par `mutations = {}` dans le bloc `finally` de Baileys (perte de clés Signal / Bad MAC) !
          // Le cache mémoire `keyCache` étant déjà mis à jour de façon synchrone ci-dessus (0ms),
          // retourner immédiatement garantit zéro course Signal, tandis que `flushPendingWrites()` attend `keysWriteChain` à l'arrêt.
          keysWriteChain = keysWriteChain
            .then(async () => {
              if (cleared) return;
              for (const batch of chunkArray(toUpsert, UPSERT_CHUNK_SIZE)) {
                if (cleared) return;
                await withRetry(`keys.set upsert (${batch.length})`, async () => {
                  const { error } = await supabase
                    .from('whatsapp_auth')
                    .upsert(batch, { onConflict: 'key' });
                  if (error) throw new Error(error.message);
                }, 4);
              }
              for (const batch of chunkArray(toDelete, DELETE_IN_CHUNK_SIZE)) {
                if (cleared) return;
                await withRetry(`keys.set delete (${batch.length})`, async () => {
                  const { error } = await supabase
                    .from('whatsapp_auth')
                    .delete()
                    .in('key', batch);
                  if (error) throw new Error(error.message);
                }, 4);
              }
            })
            .catch((err) => {
              console.error(`Erreur Supabase (keys.set ${prefix}):`, err?.message || err);
            });
        },
      },
    },
    saveCreds: () => {
      if (cleared) return credsSaveChain;
      if (creds?.registered || creds?.me?.id) {
        hadRegisteredCreds = true;
      } else if (hadRegisteredCreds) {
        // Garde-fou critique : refuse d'écraser une session déjà appairée par des creds vides !
        console.warn(`🛡️ [AuthGuard] Blocage d'un écrasement accidentel de creds appairés (${prefix}creds) !`);
        return credsSaveChain;
      }
      credsSaveChain = credsSaveChain
        .then(() => writeData('creds', creds))
        .catch((err) => console.error(`Erreur Supabase (saveCreds ${prefix}):`, err?.message || err));
      return credsSaveChain;
    },
    flushPendingWrites: async () => {
      await Promise.allSettled([credsSaveChain, keysWriteChain]);
    },
    clearState: async () => {
      cleared = true;
      hadRegisteredCreds = false;
      keyCache.clear();
      await supabase.from('whatsapp_auth').delete().like('key', `${prefix}%`);
    },
  };
}
