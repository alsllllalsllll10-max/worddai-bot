import Groq from 'groq-sdk';
import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';

// ─────────────────────────────────────────────────────────────
//  Helper: OpenAI-compatible fetch (used by OpenRouter, DeepSeek, Z.ai)
// ─────────────────────────────────────────────────────────────
async function callOpenAICompat(
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: any[],
    timeoutMs: number = 12000
): Promise<string | null> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(`${baseUrl}chat/completions`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model,
                messages,
                temperature: 0.1,
                max_tokens: 1024
            }),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (response.status === 429) return 'RATE_LIMITED';
        if (!response.ok) {
            const err = await response.text();
            console.error(`   ❌ HTTP ${response.status}:`, err.slice(0, 100));
            return null;
        }

        const data: any = await response.json();
        return data?.choices?.[0]?.message?.content || null;

    } catch (error: any) {
        clearTimeout(timeoutId);
        if (error.name === 'AbortError') {
            console.warn(`   ⏱️ Timeout after ${timeoutMs}ms`);
        } else {
            console.warn(`   ⚠️ Fetch error:`, error.message?.slice(0, 80));
        }
        return null;
    }
}

// ─────────────────────────────────────────────────────────────
//  1️⃣ OpenRouter — BEST QUALITY (Claude Sonnet / GPT-4-class)
// ─────────────────────────────────────────────────────────────
const OPENROUTER_BASE = 'https://openrouter.ai/api/v1/';
const OPENROUTER_MODEL = 'deepseek/deepseek-chat-v3-0324:free'; // free, top-tier quality

async function tryOpenRouter(messages: any[]): Promise<any> {
    if (!config.OPENROUTER_API_KEYS.length) return null;

    for (let i = 0; i < config.OPENROUTER_API_KEYS.length; i++) {
        console.log(`   → OpenRouter key ${i + 1}`);
        const content = await callOpenAICompat(
            OPENROUTER_BASE,
            config.OPENROUTER_API_KEYS[i],
            OPENROUTER_MODEL,
            messages,
            12000
        );
        if (content && content !== 'RATE_LIMITED') return { role: 'assistant', content };
        if (content === 'RATE_LIMITED') console.warn(`   ⚠️ OpenRouter key ${i + 1} rate-limited.`);
    }
    return null;
}

// ─────────────────────────────────────────────────────────────
//  2️⃣ DeepSeek — GREAT QUALITY, VERY RELIABLE
// ─────────────────────────────────────────────────────────────
const DEEPSEEK_BASE = 'https://api.deepseek.com/v1/';
const DEEPSEEK_MODEL = 'deepseek-chat';

async function tryDeepSeek(messages: any[]): Promise<any> {
    if (!config.DEEPSEEK_API_KEYS.length) return null;

    for (let i = 0; i < config.DEEPSEEK_API_KEYS.length; i++) {
        console.log(`   → DeepSeek key ${i + 1}`);
        const content = await callOpenAICompat(
            DEEPSEEK_BASE,
            config.DEEPSEEK_API_KEYS[i],
            DEEPSEEK_MODEL,
            messages,
            12000
        );
        if (content && content !== 'RATE_LIMITED') return { role: 'assistant', content };
        if (content === 'RATE_LIMITED') console.warn(`   ⚠️ DeepSeek key ${i + 1} rate-limited.`);
    }
    return null;
}

// ─────────────────────────────────────────────────────────────
//  3️⃣ Gemini — FAST AND FREE
// ─────────────────────────────────────────────────────────────
async function tryGemini(messages: any[]): Promise<any> {
    if (!config.GEMINI_API_KEYS.length) return null;

    const systemMsg = messages.find(m => m.role === 'system');
    const systemInstruction = systemMsg?.content;
    const contents = messages
        .filter(m => m.role !== 'system')
        .map(m => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }]
        }));

    for (let i = 0; i < config.GEMINI_API_KEYS.length; i++) {
        console.log(`   → Gemini key ${i + 1}`);
        try {
            const genAI = new GoogleGenAI({ apiKey: config.GEMINI_API_KEYS[i] });
            const response: any = await genAI.models.generateContent({
                model: 'gemini-2.0-flash',
                contents,
                config: { systemInstruction, temperature: 0.1 }
            } as any);

            const text = response.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) return { role: 'assistant', content: text };
        } catch (error: any) {
            console.warn(`   ⚠️ Gemini key ${i + 1} failed:`, error.message?.slice(0, 80));
        }
    }
    return null;
}

// ─────────────────────────────────────────────────────────────
//  4️⃣ Groq — BLAZING FAST, LARGE FREE QUOTA
// ─────────────────────────────────────────────────────────────
const GROQ_PRIMARY_MODEL = 'llama-3.3-70b-versatile';
const GROQ_FALLBACK_MODEL = 'llama-3.1-8b-instant';
const groqClients = config.GROQ_API_KEYS.map(key => new Groq({ apiKey: key }));
let currentGroqIndex = 0;

async function tryGroqModel(messages: any[], model: string): Promise<any> {
    for (let attempt = 0; attempt < groqClients.length; attempt++) {
        const keyIndex = (currentGroqIndex + attempt) % groqClients.length;
        console.log(`   → Groq [${model}] key ${keyIndex + 1}`);
        try {
            const completion = await groqClients[keyIndex].chat.completions.create({
                model,
                messages,
                temperature: 0.1,
                max_tokens: 1024
            });
            currentGroqIndex = (keyIndex + 1) % groqClients.length;
            return completion.choices[0].message;
        } catch (error: any) {
            const isRateLimit =
                error.status === 429 ||
                error?.error?.error?.code === 'rate_limit_exceeded' ||
                error?.error?.error?.type === 'tokens';

            if (isRateLimit) {
                console.warn(`   ⚠️ Groq [${model}] key ${keyIndex + 1} exhausted.`);
                continue;
            }
            console.error(`   ❌ Groq [${model}] key ${keyIndex + 1} error ${error.status}`);
            throw error;
        }
    }
    return null;
}

// ─────────────────────────────────────────────────────────────
//  5️⃣ Z.ai (Zhipu GLM) — LAST RESORT
// ─────────────────────────────────────────────────────────────
const ZHIPU_BASE = 'https://open.bigmodel.cn/api/paas/v4/';
const ZHIPU_MODEL = 'glm-4-flash';

async function tryZhipu(messages: any[]): Promise<any> {
    if (!config.ZHIPU_API_KEYS.length) return null;

    for (let i = 0; i < config.ZHIPU_API_KEYS.length; i++) {
        console.log(`   → Z.ai key ${i + 1}`);
        const content = await callOpenAICompat(
            ZHIPU_BASE,
            config.ZHIPU_API_KEYS[i],
            ZHIPU_MODEL,
            messages,
            10000
        );
        if (content && content !== 'RATE_LIMITED') return { role: 'assistant', content };
        if (content === 'RATE_LIMITED') console.warn(`   ⚠️ Z.ai key ${i + 1} rate-limited.`);
    }
    return null;
}

// ─────────────────────────────────────────────────────────────
//  MAIN ENTRY — Priority: Groq 70B → Groq 8B → DeepSeek → Gemini → Z.ai → OpenRouter (last resort)
//  Groq is FIRST because it's by far the fastest (sub-second latency, high free quota)
// ─────────────────────────────────────────────────────────────
export async function callLLM(messages: any[]) {
    const now = new Date().toLocaleString('ar-IQ', { timeZone: 'Asia/Baghdad' });
    const msgsWithTime = messages.map(m => {
        if (m.role === 'system') {
            return { ...m, content: m.content + `\n\n[System Info] Current date and time in Baghdad, Iraq: ${now}` };
        }
        return m;
    });

    console.log('🤖 [1] Trying Groq 70B (FASTEST)...');
    const r1 = await tryGroqModel(msgsWithTime, GROQ_PRIMARY_MODEL);
    if (r1) return r1;

    console.warn('🔄 [2] Groq 70B exhausted. Trying Groq 8B...');
    const r2 = await tryGroqModel(msgsWithTime, GROQ_FALLBACK_MODEL);
    if (r2) return r2;

    console.warn('🔄 [3] Groq exhausted. Trying DeepSeek...');
    const r3 = await tryDeepSeek(msgsWithTime);
    if (r3) return r3;

    console.warn('🔄 [4] DeepSeek exhausted. Trying Gemini...');
    const r4 = await tryGemini(msgsWithTime);
    if (r4) return r4;

    console.warn('🔄 [5] Gemini exhausted. Trying Z.ai...');
    const r5 = await tryZhipu(msgsWithTime);
    if (r5) return r5;

    console.warn('🔄 [6] Z.ai exhausted. Trying OpenRouter as final resort...');
    const r6 = await tryOpenRouter(msgsWithTime);
    if (r6) return r6;

    console.error('🚫 All 6 providers exhausted.');
    throw { status: 429, message: 'all_keys_exhausted' };
}
