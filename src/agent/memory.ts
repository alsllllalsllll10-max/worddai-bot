import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { config } from '../config.js';
import { readFileSync, existsSync } from 'fs';

// Initialize Firebase Admin safely
// Priority 1: Load from environment variable (for cloud deployment like Railway)
// Priority 2: Load from local service-account.json file (for local development)
let db: ReturnType<typeof getFirestore> | null = null;

try {
    let serviceAccount: object | null = null;
    const serviceAccountEnv = process.env['FIREBASE_SERVICE_ACCOUNT_JSON'];

    if (serviceAccountEnv) {
        try {
            serviceAccount = JSON.parse(serviceAccountEnv);
            console.log('✅ Firebase: Loaded credentials from environment variable.');
        } catch {
            console.error('⛔ FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.');
        }
    } else if (existsSync(config.GOOGLE_APPLICATION_CREDENTIALS)) {
        serviceAccount = JSON.parse(readFileSync(config.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
        console.log('✅ Firebase: Loaded credentials from local file.');
    } else {
        console.error(
            `⛔ Firebase credentials not found. Set FIREBASE_SERVICE_ACCOUNT_JSON env var ` +
            `or provide service-account.json at: ${config.GOOGLE_APPLICATION_CREDENTIALS}`
        );
    }

    if (serviceAccount && getApps().length === 0) {
        initializeApp({
            credential: cert(serviceAccount as any)
        });
        db = getFirestore();
        console.log('✅ Firebase Firestore initialized successfully.');
    }
} catch (error: any) {
    console.error('⛔ Firebase initialization failed:', error.message);
    console.error('   → Bot will run but WITHOUT message history/memory.');
}

type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface MemoryEntry {
    id?: string;
    userId: number;
    role: MessageRole;
    content: string;
    name?: string;
    timestamp: number;
}

class MemoryManager {
    private get isReady(): boolean {
        return db !== null;
    }

    public async addMessage(userId: number, role: MessageRole, content: string, name?: string) {
        if (!this.isReady) return;
        try {
            const collectionRef = db!.collection('users').doc(userId.toString()).collection('messages');
            await collectionRef.add({
                userId,
                role,
                content,
                name: name || null,
                timestamp: Date.now()
            });
        } catch (error: any) {
            console.error('[Memory] Failed to add message:', error.message);
        }
    }

    public async getHistory(userId: number, limit: number = 50): Promise<MemoryEntry[]> {
        if (!this.isReady) return [];
        try {
            const snapshot = await db!.collection('users').doc(userId.toString()).collection('messages')
                .orderBy('timestamp', 'desc')
                .limit(limit)
                .get();

            const rows = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as MemoryEntry));
            return rows.reverse(); // Return in chronological order
        } catch (error: any) {
            console.error('[Memory] Failed to get history:', error.message);
            return [];
        }
    }

    public async incrementWordCount(userId: number): Promise<number> {
        if (!this.isReady) return 0;
        try {
            const docRef = db!.collection('users').doc(userId.toString());
            await docRef.set({ wordCount: FieldValue.increment(1) }, { merge: true });
            const doc = await docRef.get();
            return doc.data()?.wordCount || 1;
        } catch (error: any) {
            console.error('[Memory] Failed to increment word count:', error.message);
            return 0;
        }
    }
    
    public async clearHistory(userId: number) {
        if (!this.isReady) return;
        try {
            const snapshot = await db!.collection('users').doc(userId.toString()).collection('messages').get();
            const batch = db!.batch();
            snapshot.docs.forEach((doc) => {
                batch.delete(doc.ref);
            });
            await batch.commit();
        } catch (error: any) {
            console.error('[Memory] Failed to clear history:', error.message);
        }
    }
}

export const memory = new MemoryManager();
