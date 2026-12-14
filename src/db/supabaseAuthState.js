import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

/**
 * Stocke la session Baileys (creds + keys) directement dans Supabase (`public.whatsapp_auth`).
 * Cela permet d'héberger le bot sur n'importe quel hébergeur gratuit (Koyeb, Render, Fly.io...)
 * SANS avoir besoin d'un disque/volume persistant : la session WhatsApp survit aux redéploiements.
 */
export async function useSupabaseAuthState() {
  const supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const readData = async (key) => {
    const { data, error } = await supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    if (error || !data) return null;
    return JSON.parse(JSON.stringify(data.value), BufferJSON.reviver);
  };

  const writeData = async (key, value) => {
    const serialized = JSON.parse(JSON.stringify(value, BufferJSON.replacer));
    const { error } = await supabase
      .from('whatsapp_auth')
      .upsert({ key, value: serialized }, { onConflict: 'key' });

    if (error) {
      console.error(`Erreur Supabase (writeData ${key}):`, error.message);
    }
  };

  const removeData = async (key) => {
    const { error } = await supabase.from('whatsapp_auth').delete().eq('key', key);
    if (error) {
      console.error(`Erreur Supabase (removeData ${key}):`, error.message);
    }
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              result[id] = value;
            })
          );
          return result;
        },
        set: async (data) => {
          const tasks = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(key, value) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await writeData('creds', creds);
    },
    clearState: async () => {
      await supabase.from('whatsapp_auth').delete().neq('key', '');
    },
  };
}
