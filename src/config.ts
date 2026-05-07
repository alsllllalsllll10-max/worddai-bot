import dotenv from 'dotenv';
dotenv.config();

function getEnv(key: string, required: boolean = true): string {
    const value = process.env[key];
    if (required && !value) {
        console.error(`⛔ CRITICAL: Missing required environment variable: ${key}`);
        console.error(`   → Set it in Railway dashboard under Variables tab.`);
        // Instead of throwing immediately, log clearly and return empty
        // This allows the process to start and show the health check
        // so Railway doesn't think it crashed completely
        return '';
    }
    return value || '';
}

// Validate critical vars at startup but don't crash the process
function validateConfig() {
    const missing: string[] = [];
    if (!process.env['TELEGRAM_BOT_TOKEN']) missing.push('TELEGRAM_BOT_TOKEN');
    if (!process.env['GROQ_API_KEYS']) missing.push('GROQ_API_KEYS');
    
    if (missing.length > 0) {
        console.error('═══════════════════════════════════════════════════');
        console.error('⛔ MISSING REQUIRED ENVIRONMENT VARIABLES:');
        missing.forEach(v => console.error(`   → ${v}`));
        console.error('═══════════════════════════════════════════════════');
    }
}

validateConfig();

export const config = {
    TELEGRAM_BOT_TOKEN: getEnv('TELEGRAM_BOT_TOKEN'),
    ADMIN_ID: parseInt(getEnv('ADMIN_ID', false) || '0', 10),
    ALLOWED_USER_IDS: getEnv('ALLOWED_USER_IDS', false)
        ? getEnv('ALLOWED_USER_IDS', false).split(',').map(id => parseInt(id.trim(), 10)).filter(id => !isNaN(id))
        : [],
    GROQ_API_KEYS: getEnv('GROQ_API_KEYS', false)
        ? getEnv('GROQ_API_KEYS', false).split(',').map(k => k.trim()).filter(Boolean)
        : [],
    GEMINI_API_KEYS: getEnv('GEMINI_API_KEYS', false)
        ? getEnv('GEMINI_API_KEYS', false).split(',').map(k => k.trim()).filter(Boolean)
        : [],
    ZHIPU_API_KEYS: getEnv('ZHIPU_API_KEYS', false)
        ? getEnv('ZHIPU_API_KEYS', false).split(',').map(k => k.trim()).filter(Boolean)
        : [],
    DEEPSEEK_API_KEYS: getEnv('DEEPSEEK_API_KEYS', false)
        ? getEnv('DEEPSEEK_API_KEYS', false).split(',').map(k => k.trim()).filter(Boolean)
        : [],
    OPENROUTER_API_KEYS: getEnv('OPENROUTER_API_KEYS', false)
        ? getEnv('OPENROUTER_API_KEYS', false).split(',').map(k => k.trim()).filter(Boolean)
        : [],
    GOOGLE_APPLICATION_CREDENTIALS: getEnv('GOOGLE_APPLICATION_CREDENTIALS', false) || './service-account.json',
    ELEVENLABS_API_KEYS: getEnv('ELEVENLABS_API_KEYS', false)
        ? getEnv('ELEVENLABS_API_KEYS', false).split(',').map(k => k.trim()).filter(Boolean)
        : [],
};
