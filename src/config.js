import 'dotenv/config';

export const config = {
  prefix: process.env.BOT_PREFIX || '!',
  botName: process.env.BOT_NAME || 'Yuri',
  ownerName: process.env.OWNER_NAME || 'Malcolm Yoann',
  ownerNumbers: (process.env.OWNER_NUMBERS || '237693048678,280680525205575')
    .split(',')
    .map((n) => n.replace(/\D/g, ''))
    .filter(Boolean),
  port: Number(process.env.PORT) || 3000,
  authDir: process.env.AUTH_DIR || 'auth_info_baileys',
  allowPrivateChat: (process.env.ALLOW_PRIVATE_CHAT || 'true').toLowerCase() === 'true',
  pairingPhoneNumber: (process.env.PAIRING_PHONE_NUMBER || '').replace(/\D/g, ''),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, ''),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^GEMINI_MODEL=/i, '')
    .replace(/^["']|["']$/g, '')
    .replace(/^models\//i, '')
    .replace(/\s+/g, '')
    .replace(/^gemini-2\.[05](-flash(-lite)?)?$/i, 'gemini-3.5-flash-lite'),
  quizRoundSeconds: Math.max(10, Number(process.env.QUIZ_ROUND_SECONDS) || 30),
  riddleRoundSeconds: Math.max(15, Number(process.env.RIDDLE_ROUND_SECONDS) || 45),
};
