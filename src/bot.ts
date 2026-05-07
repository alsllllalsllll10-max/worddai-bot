import { Bot, Context } from 'grammy';
import { InputFile } from 'grammy';
import { config } from './config.js';
import { processUserMessage } from './agent/loop.js';
import { memory } from './agent/memory.js';
import { createReadStream, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import Groq from 'groq-sdk';
import { generateSpeech } from './tts.js';
import { ADMIN_SECRET, isAdmin, sendAdminPanel, handleAdminCallback, handleBroadcast } from './admin.js';

import { autoRetry } from '@grammyjs/auto-retry';
import pLimit from 'p-limit';

export const bot = new Bot(config.TELEGRAM_BOT_TOKEN);
bot.api.config.use(autoRetry());
const groq = new Groq({ apiKey: config.GROQ_API_KEYS[0] });
const llmLimit = pLimit(5);

// --- Ad System ---
const AD_EVERY_N_MESSAGES = 10;

async function trackAndSendAd(ctx: Context, userId: number) {
    const current = await memory.incrementWordCount(userId);
    if (current > 0 && current % AD_EVERY_N_MESSAGES === 0) {
        const adMessage = `ممتاز! لاحظت أنك تعلمت ${current} كلمات بالفعل، وهذا يدل على التزامك وتقدّمك في تعلم اللغة الإنجليزية.\n\nأيضًا، إذا احتجت لمساعدة في إعداد أبحاث تخرج أو تقارير علمية أكاديمية أو عمل مشاريع وبأسعار مناسبة وجودة عالية، يمكنك مراسلتي من هنا : @Abdullah1Ibrahim`;
        await ctx.reply(adMessage);
    }
}

// ===================================================================
//  🔐 الجدار الأمني الأول: وضع الصيانة
//  يوقف البوت عن الرد على الجميع ماعدا المالك
// ===================================================================
bot.use(async (ctx: Context, next: () => Promise<void>) => {
    const userId = ctx.from?.id;
    if (!userId) return;

    const inMaintenance = process.env['MAINTENANCE_MODE'] === 'true';
    if (inMaintenance && userId !== config.ADMIN_ID) {
        if (ctx.message) {
            await ctx.reply('🛑 البوت حالياً في وضع الصيانة والتحديث.\n\nسنعود قريباً إن شاء الله. 🙏');
        }
        return; // لا نمرر الرسالة لأي معالج آخر
    }

    await next();
});

// ===================================================================
//  🔐 الجدار الأمني الثاني: معالجة نقرات أزرار لوحة التحكم
// ===================================================================
bot.on('callback_query:data', async (ctx) => {
    if (ctx.callbackQuery.data.startsWith('admin_')) {
        await handleAdminCallback(ctx);
        return;
    }
    await ctx.answerCallbackQuery();
});

bot.command('start', async (ctx) => {
    await ctx.reply(`أهلاً بك.

أنا الأستاذ WordAI، مساعدك في تعلم اللغة الإنجليزية.

في الحقيقة أن معظم المتعلمين يعرفون كلمات كثيرة، لكنهم يتوقفون عند الفهم النظري.

المشكلة ليست في الكلمة نفسها، بل في أنك لا تسمعها كما تُقال بالواقع، ولا تستخدمها فورًا في حياتك الواقعية.

هنا يأتي دور WordAI 

أرسل أي كلمة إنجليزية، وستحصل فورًا على: 

• النطق الحقيقي من متحدثين أصليين
• المعنى الدقيق بالعربية
• جملة طبيعية توضح كيف تُستخدم هذه الكلمة فورًا في واقعك 

وبهذا الشكل، تتحول الكلمة من معلومة إلى مهارة.
أرسل كلمة، ودع WordAI يريك كيف تُنطق وتُستخدم في الحياة اليومية.`);
});

bot.command('clear', async (ctx) => {
    if (ctx.from) {
        await memory.clearHistory(ctx.from.id);
        await ctx.reply("تم مسح سجل المحادثة.");
    }
});

// ===================================================================
//  📡 أمر البث (للمالك فقط)
// ===================================================================
bot.command('broadcast', async (ctx) => {
    if (!isAdmin(ctx)) return; // تجاهل صامت لأي شخص غير المالك
    await handleBroadcast(ctx, bot);
});

bot.on(['message:photo', 'message:document', 'message:video', 'message:audio', 'message:sticker', 'message:animation'], async (ctx) => {
    await ctx.reply("أعتذر منك يا صديقي، أنا لا أستطيع قراءة الملفات أو الصور نهائياً. 😅\n\nمهمتي مقتصرة فقط على مساعدتك في نطق الكلمات الإنجليزية وتعليمك كيف تستخدمها في المواقف الحقيقية. أرسل لي أي كلمة إنجليزية كنص (Text) أو رسالة صوتية (Voice) وسأقوم بالواجب! 🚀");
});

bot.on('message:text', async (ctx) => {
    const userId = ctx.from.id;
    const text = ctx.message.text;

    // ===================================================================
    //  🔐 الجدار الأمني الثالث: اعتراض كلمة السر الإدارية
    //  هذا الكود يعمل قبل الذكاء الاصطناعي بالكامل.
    //  كلمة السر لن تصل للـ AI أبداً في أي حال.
    // ===================================================================
    if (text.trim() === ADMIN_SECRET) {
        if (isAdmin(ctx)) {
            // ✅ هو المالك فعلاً: افتح لوحة التحكم
            await sendAdminPanel(ctx);
        }
        // ❌ شخص آخر كتب كلمة السر: تجاهل صامت تام (لا رد، لا خطأ، لا شيء)
        // لن نُعلمه أن هناك كلمة سر أصلاً
        return; // نوقف المعالجة هنا دائماً، سواء كان مالك أو لا
    }

    await ctx.replyWithChatAction('typing');

    try {
        const response = await llmLimit(() => processUserMessage(userId, text));
        
        const maxLength = 4000;
        if (response.length > maxLength) {
            for (let i = 0; i < response.length; i += maxLength) {
                await ctx.reply(response.substring(i, i + maxLength));
            }
        } else {
            await ctx.reply(response);
        }
        await trackAndSendAd(ctx, userId);
    } catch (error: any) {
        console.error("Error processing text message:", error);
        if (error.status === 429 || error?.error?.error?.code === 'rate_limit_exceeded') {
            await ctx.reply("عذراً، الخادم يواجه ضغطاً كبيراً وتم استنفاد الحد اليومي للطلبات المجانية. يُرجى المحاولة لاحقاً.");
        } else {
            await ctx.reply("حدث خطأ غير متوقع أثناء معالجة طلبك، الرجاء المحاولة مرة أخرى.");
        }
    }
});

// Detect if the voice message mentions the bot's name
function mentionsAbdullah(text: string): boolean {
    const lower = text.toLowerCase();
    return lower.includes('عبدالله') || lower.includes('abdullah') || lower.includes('abdallah');
}

bot.on('message:voice', async (ctx) => {
    const userId = ctx.from.id;
    await ctx.replyWithChatAction('typing');

    try {
        const file = await ctx.getFile();
        const url = `https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${file.file_path}`;
        
        const response = await fetch(url);
        const buffer = await response.arrayBuffer();
        
        const tmpPath = join(tmpdir(), `voice_${userId}_${Date.now()}.ogg`);
        writeFileSync(tmpPath, Buffer.from(buffer));
        
        // Transcribe voice to text
        const transcription = await groq.audio.transcriptions.create({
            file: createReadStream(tmpPath),
            model: "whisper-large-v3",
            prompt: "Please transcribe the Arabic/English voice message accurately.",
            response_format: "json",
            temperature: 0.0
        });

        const text = transcription.text;
        const calledByName = mentionsAbdullah(text);

        await ctx.reply(`🔊 سَمِعتُك تقول:\n"${text}"\n\nأنا أُفكر الآن...`);

        // Get text response from AI
        const agentResponse = await llmLimit(() => processUserMessage(userId, text));

        // If the user called Abdullah by name → also reply with voice audio
        if (calledByName) {
            await ctx.replyWithChatAction('record_voice');
            const audioPath = await generateSpeech(agentResponse);
            if (audioPath) {
                await bot.api.sendAudio(userId, new InputFile(audioPath, 'reply.mp3'));
            }
        }

        // Always send text reply
        const maxLength = 4000;
        if (agentResponse.length > maxLength) {
            for (let i = 0; i < agentResponse.length; i += maxLength) {
                await ctx.reply(agentResponse.substring(i, i + maxLength));
            }
        } else {
            await ctx.reply(agentResponse);
        }

    } catch (error: any) {
        console.error("Voice Error:", error);
        if (error.status === 429 || error?.error?.error?.code === 'rate_limit_exceeded') {
            await ctx.reply("عذراً، الخادم يواجه ضغطاً كبيراً وتم استنفاد الحد اليومي للطلبات المجانية. يُرجى المحاولة لاحقاً.");
        } else {
            await ctx.reply("حدث خطأ أثناء محاولة فهم رسالتك الصوتية.");
        }
    }
});
