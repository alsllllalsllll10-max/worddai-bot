import { Context, InlineKeyboard } from 'grammy';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './config.js';

// ===================================================================
//  🔐 ثابت كلمة السر للدخول للوحة التحكم
//  لن يصل إلى الذكاء الاصطناعي أبداً، يُعالج هنا فقط.
// ===================================================================
export const ADMIN_SECRET = 'عبدالله55555عبدالله';

// ===================================================================
//  ✅ التحقق الفولاذي: هل المرسل هو أنت (صاحب البوت) فقط؟
//  يُقارن رقم ID المرسل برقمك المسجل في الإعدادات.
//  إذا كان شخص آخر كتب كلمة السر، يتم إخفاؤها تلقائياً.
// ===================================================================
export function isAdmin(ctx: Context): boolean {
    return ctx.from?.id === config.ADMIN_ID;
}

// ===================================================================
//  📊 جلب الإحصائيات من Firebase مباشرة
// ===================================================================
async function getStats(): Promise<{ totalUsers: number; todayUsers: number; totalMessages: number }> {
    const db = getFirestore();
    const usersSnapshot = await db.collection('users').get();
    const totalUsers = usersSnapshot.size;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startTimestamp = startOfDay.getTime();

    let todayUsers = 0;
    let totalMessages = 0;

    for (const userDoc of usersSnapshot.docs) {
        const messagesSnapshot = await db
            .collection('users')
            .doc(userDoc.id)
            .collection('messages')
            .where('timestamp', '>=', startTimestamp)
            .get();

        if (messagesSnapshot.size > 0) todayUsers++;

        const allMessages = await db
            .collection('users')
            .doc(userDoc.id)
            .collection('messages')
            .count()
            .get();

        totalMessages += allMessages.data().count;
    }

    return { totalUsers, todayUsers, totalMessages };
}

// ===================================================================
//  🎛  لوحة التحكم: إرسال القائمة الرئيسية بالأزرار
// ===================================================================
export async function sendAdminPanel(ctx: Context) {
    const keyboard = new InlineKeyboard()
        .text('📊 الإحصائيات', 'admin_stats')
        .text('📢 بث رسالة', 'admin_broadcast')
        .row()
        .text('🛑 وضع الصيانة: تشغيل', 'admin_maintenance_on')
        .text('✅ وضع الصيانة: إيقاف', 'admin_maintenance_off')
        .row()
        .text('🔄 إعادة تشغيل البوت', 'admin_restart');

    await ctx.reply(
        '🎛 *لوحة تحكم WordAI*\n\nأهلاً يا مالك البوت، اختر ما تريد:',
        {
            parse_mode: 'Markdown',
            reply_markup: keyboard
        }
    );
}

// ===================================================================
//  📌 معالجة نقرات الأزرار (Callback Queries)
// ===================================================================
export async function handleAdminCallback(ctx: Context) {
    if (!isAdmin(ctx)) {
        // تجاهل صامت تماماً لأي شخص غير المالك حتى لو حصل على الأزرار
        await ctx.answerCallbackQuery();
        return;
    }

    const data = ctx.callbackQuery?.data;

    if (data === 'admin_stats') {
        await ctx.answerCallbackQuery('جاري جلب الإحصائيات...');
        try {
            const stats = await getStats();
            await ctx.reply(
                `📊 *إحصائيات WordAI*\n\n` +
                `👥 إجمالي المستخدمين: *${stats.totalUsers}*\n` +
                `🟢 نشطوا اليوم: *${stats.todayUsers}*\n` +
                `💬 إجمالي الرسائل: *${stats.totalMessages}*`,
                { parse_mode: 'Markdown' }
            );
        } catch (e) {
            console.error('[Admin] Stats error:', e);
            await ctx.reply('حدث خطأ أثناء جلب الإحصائيات، تحقق من اتصال Firebase.');
        }
        return;
    }

    if (data === 'admin_broadcast') {
        await ctx.answerCallbackQuery();
        await ctx.reply(
            '📢 *وضع البث*\n\nأرسل رسالتك الآن وستصل لجميع المستخدمين.\nاكتب:\n`/broadcast نص رسالتك هنا`',
            { parse_mode: 'Markdown' }
        );
        return;
    }

    if (data === 'admin_maintenance_on') {
        await ctx.answerCallbackQuery('تم تفعيل وضع الصيانة ✅');
        process.env['MAINTENANCE_MODE'] = 'true';
        await ctx.reply('🛑 *وضع الصيانة مُفعَّل*\nالمستخدمون يتلقون رسالة الصيانة الآن.', { parse_mode: 'Markdown' });
        return;
    }

    if (data === 'admin_maintenance_off') {
        await ctx.answerCallbackQuery('تم إيقاف وضع الصيانة ✅');
        process.env['MAINTENANCE_MODE'] = 'false';
        await ctx.reply('✅ *البوت يعمل بشكل طبيعي الآن*', { parse_mode: 'Markdown' });
        return;
    }

    if (data === 'admin_restart') {
        await ctx.answerCallbackQuery('جاري إعادة التشغيل...');
        await ctx.reply('🔄 إعادة التشغيل... سيعود البوت خلال ثوانٍ.');
        setTimeout(() => process.exit(0), 1000); // Railway/PM2 ستُعيد تشغيله تلقائياً
        return;
    }

    await ctx.answerCallbackQuery();
}

// ===================================================================
//  📡 معالجة أمر البث /broadcast
// ===================================================================
export async function handleBroadcast(ctx: Context, bot: any) {
    if (!isAdmin(ctx)) return;

    const text = ctx.message?.text?.replace('/broadcast', '').trim();
    if (!text) {
        await ctx.reply('أرسل الرسالة بالشكل التالي:\n`/broadcast نص رسالتك`', { parse_mode: 'Markdown' });
        return;
    }

    const db = getFirestore();
    const usersSnapshot = await db.collection('users').get();
    let sent = 0;
    let failed = 0;

    for (const userDoc of usersSnapshot.docs) {
        const userId = parseInt(userDoc.id, 10);
        try {
            await bot.api.sendMessage(userId, text);
            sent++;
        } catch {
            failed++;
        }
    }

    await ctx.reply(`📢 *البث اكتمل*\n✅ تم الإرسال: ${sent}\n❌ فشل: ${failed}`, { parse_mode: 'Markdown' });
}
