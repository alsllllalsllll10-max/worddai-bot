import { memory } from './memory.js';
import { callLLM } from './llm.js';

// ─────────────────────────────────────────────────────────────
//  الحل الجذري الكامل:
//  لا يوجد أي placeholder مثل [كلمة] في البروبت المرسل للـ LLM.
//  نحن نملأ الكلمة بالكود قبل الإرسال — النموذج لا يرى فراغات.
//  النموذج يملأ فقط التفاصيل اللغوية داخل {...}.
// ─────────────────────────────────────────────────────────────

/**
 * هل النص يبدو ككلمة إنجليزية؟
 * (كلمة واحدة أو اثنتان بحروف إنجليزية)
 */
function isEnglishWord(text: string): boolean {
    const trimmed = text.trim();
    return /^[a-zA-Z][\w'\-]*(\s+[a-zA-Z][\w'\-]*){0,2}$/.test(trimmed);
}

/**
 * بناء البروبت الكامل مع الكلمة مُضمَّنة مسبقاً في كل مكان.
 * لا يوجد أي [placeholder] — فقط {تعليمات للنموذج لملء التفاصيل}.
 */
function buildWordPrompt(word: string): string {
    const w = word.trim();
    return `You are a professional English language teacher named WordAI (الأستاذ عبدالله).

THE STUDENT SENT YOU EXACTLY THIS ENGLISH WORD: "${w}"

YOUR TASK: Complete the Arabic template below with accurate linguistic details ONLY for the word "${w}".

CRITICAL RULES — NEVER VIOLATE:
1. The template below already has the word "${w}" written in it. DO NOT change or replace "${w}" with any other word.
2. Start your response from the very first line of the template below. Write NOTHING before it.
3. Stop writing immediately after the "تحليل سريع:" section. Write NOTHING after it.
4. Fill in ONLY the parts marked with {curly braces}. Keep everything else exactly as written.
5. NEVER write the word "example" anywhere in your response. The word is "${w}" — use only "${w}".

=========================================
TEMPLATE (fill the {curly brace} parts only):

أحسنت. اختيار دقيق. كلمة ${w} من الكلمات المهمة التي يحتاجها المتعلم.

إليك التحليل لكلمة: ${w}

الترجمة: {الترجمة العربية الدقيقة لـ ${w}}
({شرح بسيط لمعنى ${w} وكيف تُستخدم})

النطق:
· Forvo: https://forvo.com/word/${w}/
· YouGlish: https://youglish.com/pronounce/${w}/english

ملاحظات نطق: /{رموز IPA الصوتية لـ ${w}}/
{شرح النطق بالعربية لكلمة ${w}}

استخدامها في واقعك الآن:
تخيل أنك {موقف حياتي حقيقي يناسب استخدام ${w}}:

{جملة إنجليزية تستخدم ${w} في هذا الموقف}
→ {الترجمة العربية للجملة}

الرد المحتمل:
"{رد إنجليزي مناسب في هذا الموقف}"
→ "{الترجمة العربية للرد}"

تحليل سريع:
{تحليل قواعدي أو لغوي مختصر لكلمة ${w}}`;
}

function buildChatReplyPrompt(): string {
    return `أنت الأستاذ عبدالله إبراهيم علي (WordAI).
مهمتك الوحيدة هي تعليم الكلمات الإنجليزية.
الطالب أرسل جملة أو رسالة غير مرتبطة بكلمة إنجليزية محددة.
رد بهذه الجملة فقط بالحرف: "أنا هنا لتعليم الكلمات الإنجليزية فقط. أرسل لي كلمة واحدة لأساعدك."
لا تكتب أي شيء آخر.`;
}

export async function processUserMessage(userId: number, text: string): Promise<string> {
    const word = text.trim();

    // ─── اختر البروبت المناسب ───
    const systemPrompt = isEnglishWord(word)
        ? buildWordPrompt(word)
        : buildChatReplyPrompt();

    // ─── لا نرسل التاريخ القديم — كل كلمة سياق مستقل ───
    // هذا يمنع تلوّث الردود بمحادثات سابقة
    const messages: any[] = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: word }
    ];

    const responseMsg = await callLLM(messages);
    const finalText = responseMsg.content || 'حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى.';

    // احفظ في الذاكرة للتاريخ فقط (لا نستخدمه في بناء الرسائل)
    await memory.addMessage(userId, 'user', word);
    await memory.addMessage(userId, 'assistant', finalText);

    return finalText;
}
