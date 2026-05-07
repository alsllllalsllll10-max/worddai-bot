import { bot } from './bot.js';
import http from 'http';
import { run } from '@grammyjs/runner';

// ─────────────────────────────────────────────────────────────
//  Global Process-Level Error Handlers
//  These prevent the process from crashing on ANY unhandled error
// ─────────────────────────────────────────────────────────────
process.on('uncaughtException', (err) => {
    console.error('[FATAL] Uncaught Exception:', err.message);
    console.error(err.stack);
    // Don't exit — keep the bot alive
});

process.on('unhandledRejection', (reason: any) => {
    console.error('[FATAL] Unhandled Rejection:', reason?.message || reason);
    // Don't exit — keep the bot alive
});

async function start() {
    console.log("Starting AbdClaw with High-Concurrency Runner...");
    
    // إنشاء خادم ويب وهمي بسيط جداً (Web Server)
    // هذا ضروري جداً لمنصات مثل Railway لأنها تتوقع من التطبيق أن يتصل بمنفذ (Port) معين.
    const port = process.env.PORT || 3000;
    const server = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ 
            status: 'ok', 
            bot: 'AbdClaw',
            uptime: Math.floor(process.uptime()),
            memory: Math.round(process.memoryUsage().rss / 1024 / 1024) + 'MB'
        }));
    });

    server.listen(port, () => {
        console.log(`Health check server listening on port ${port}`);
    });

    server.on('error', (err) => {
        console.error('[Server Error]', err.message);
    });

    // Global Error Handler (Prevents the bot process from crashing under massive load)
    bot.catch((err) => {
        const ctx = err.ctx;
        console.error(`[Global Error] while handling update ${ctx.update.update_id}:`);
        const e = err.error;
        console.error("Details:", e);
    });

    // Start listening to Telegram via concurrent Runner
    const runner = run(bot);
    
    bot.api.getMe().then((botInfo) => {
        console.log(`AbdClaw is running 24/7 as @${botInfo.username}`);
        console.log("System is fully ready and protected to handle 1000+ concurrent messages 🚀");
    }).catch((err) => {
        console.error("Failed to get bot info:", err.message);
    });

    // Graceful shutdown
    const stopRunner = () => {
        if (runner.isRunning()) {
            runner.stop();
            console.log("Bot stopped gracefully.");
        }
        server.close();
    };
    process.once('SIGINT', stopRunner);
    process.once('SIGTERM', stopRunner);
}

start().catch((err) => {
    console.error("Failed to start AbdClaw:", err);
    // على Railway: لا تخرج فوراً، انتظر حتى يتم إعادة التشغيل
    process.exit(1);
});
