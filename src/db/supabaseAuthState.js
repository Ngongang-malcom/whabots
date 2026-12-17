import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

function getSupabaseClient() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Liste les appareils WhatsApp enregistrés dans Supabase.
 */
export async function listSavedSessions() {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('whatsapp_sessions')
    .select('id, label, pairing_phone, created_at')
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Erreur Supabase (listSavedSessions):', error.message);
    return [];
  }
  return data || [];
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

  const readData = async (key) => {
    const { data, error } = await supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', `${prefix}${key}`)
      .maybeSingle();

    if (error || !data) return null;
    return JSON.parse(JSON.stringify(data.value), BufferJSON.reviver);
  };

  const writeData = async (key, value) => {
    const serialized = JSON.parse(JSON.stringify(value, BufferJSON.replacer));
    const { error } = await supabase
      .from('whatsapp_auth')
      .upsert({ key: `${prefix}${key}`, value: serialized }, { onConflict: 'key' });

    if (error) {
      console.error(`Erreur Supabase (writeData ${prefix}${key}):`, error.message);
    }
  };

  const removeData = async (key) => {
    const { error } = await supabase.from('whatsapp_auth').delete().eq('key', `${prefix}${key}`);
    if (error) {
      console.error(`Erreur Supabase (removeData ${prefix}${key}):`, error.message);
    }
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result = {};
          if (!ids || ids.length === 0) return result;
          const fullKeys = ids.map((id) => `${prefix}${type}-${id}`);
          const { data, error } = await supabase
            .from('whatsapp_auth')
            .select('key, value')
            .in('key', fullKeys);

          if (error) {
            console.error(`Erreur Supabase (keys.get ${type}):`, error.message);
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
              supabase
                .from('whatsapp_auth')
                .upsert(toUpsert, { onConflict: 'key' })
                .then(({ error }) => {
                  if (error) console.error('Erreur Supabase (keys.set upsert):', error.message);
                })
            );
          }
          if (toDelete.length > 0) {
            tasks.push(
              supabase
                .from('whatsapp_auth')
                .delete()
                .in('key', toDelete)
                .then(({ error }) => {
                  if (error) console.error('Erreur Supabase (keys.set delete):', error.message);
                })
            );
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await writeData('creds', creds);
    },
    clearState: async () => {
      await supabase.from('whatsapp_auth').delete().like('key', `${prefix}%`);
    },
  };
}
