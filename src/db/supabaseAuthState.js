import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

function getSupabaseClient() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
        console.warn(`⚠️ Supabase (${label}) tentative ${attempt}/${maxAttempts} échouée (${err?.message || err}) — nouvel essai dans ${delay}ms…`);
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
 * Stocke la session Baileys (creds + keys) dans Supabase (`public.whatsapp_auth`)
 * avec un préfixe `${sessionId}::` pour supporter plusieurs appareils simultanés.
 */
export async function useSupabaseAuthState(sessionId = 'default') {
  const supabase = getSupabaseClient();
  const prefix = `${sessionId}::`;
  let cleared = false;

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
    }, 3);
  };

  const existingCreds = await readData('creds');
  const creds = existingCreds || initAuthCreds();
  let hadRegisteredCreds = Boolean(existingCreds && (existingCreds.registered || existingCreds.me?.id));
  let credsSaveChain = Promise.resolve();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result = {};
          if (!ids || ids.length === 0) return result;
          const fullKeys = ids.map((id) => `${prefix}${type}-${id}`);

          let data = null;
          try {
            data = await withRetry(`keys.get ${type}`, async () => {
              const res = await supabase
                .from('whatsapp_auth')
                .select('key, value')
                .in('key', fullKeys);
              if (res.error) throw new Error(res.error.message);
              return res.data;
            }, 3);
          } catch (err) {
            console.error(`Erreur Supabase (keys.get ${type}):`, err?.message || err);
            return result;
          }

          const byKey = new Map();
          for (const row of data || []) {
            byKey.set(row.key, row.value);
          }

          for (const id of ids) {
            const raw = byKey.get(`${prefix}${type}-${id}`);
            if (raw === undefined || raw === null) continue;
            let value = JSON.parse(JSON.stringify(raw), BufferJSON.reviver);
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            result[id] = value;
          }
          return result;
        },
        set: async (data) => {
          if (cleared) return;
          const toUpsert = [];
          const toDelete = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              const fullKey = `${prefix}${category}-${id}`;
              if (value) {
                toUpsert.push({
                  key: fullKey,
                  value: JSON.parse(JSON.stringify(value, BufferJSON.replacer)),
                });
              } else {
                toDelete.push(fullKey);
              }
            }
          }

          const tasks = [];
          if (toUpsert.length > 0) {
            tasks.push(
              withRetry(`keys.set upsert`, async () => {
                const { error } = await supabase
                  .from('whatsapp_auth')
                  .upsert(toUpsert, { onConflict: 'key' });
                if (error) throw new Error(error.message);
              }, 3).catch((err) => console.error('Erreur Supabase (keys.set upsert):', err?.message || err))
            );
          }
          if (toDelete.length > 0) {
            tasks.push(
              withRetry(`keys.set delete`, async () => {
                const { error } = await supabase
                  .from('whatsapp_auth')
                  .delete()
                  .in('key', toDelete);
                if (error) throw new Error(error.message);
              }, 3).catch((err) => console.error('Erreur Supabase (keys.set delete):', err?.message || err))
            );
          }
          await Promise.all(tasks);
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
    clearState: async () => {
      cleared = true;
      hadRegisteredCreds = false;
      await supabase.from('whatsapp_auth').delete().like('key', `${prefix}%`);
    },
  };
}
