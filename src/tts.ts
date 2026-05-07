import { config } from './config.js';
import { writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Adam - natural English male voice on ElevenLabs
const VOICE_ID = 'pNInz6obpgDQGcFmaJgB';

let currentKeyIndex = 0;

export async function generateSpeech(text: string): Promise<string | null> {
    const keys = config.ELEVENLABS_API_KEYS;
    if (!keys || keys.length === 0) {
        console.warn('No ELEVENLABS_API_KEYS set — voice disabled.');
        return null;
    }

    // Limit to 500 chars so the audio isn't too long
    const truncated = text.slice(0, 500);

    for (let attempt = 0; attempt < keys.length; attempt++) {
        const keyIndex = (currentKeyIndex + attempt) % keys.length;
        const apiKey = keys[keyIndex];

        try {
            const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}`, {
                method: 'POST',
                headers: {
                    'Accept': 'audio/mpeg',
                    'Content-Type': 'application/json',
                    'xi-api-key': apiKey
                },
                body: JSON.stringify({
                    text: truncated,
                    model_id: 'eleven_monolingual_v1',
                    voice_settings: { stability: 0.5, similarity_boost: 0.75 }
                })
            });

            if (response.status === 429 || response.status === 401) {
                console.warn(`ElevenLabs key ${keyIndex + 1} exhausted/invalid. Trying next...`);
                currentKeyIndex = (keyIndex + 1) % keys.length;
                continue;
            }

            if (!response.ok) {
                console.error('ElevenLabs error:', response.status);
                return null;
            }

            const buffer = Buffer.from(await response.arrayBuffer());
            const tmpPath = join(tmpdir(), `tts_${Date.now()}.mp3`);
            writeFileSync(tmpPath, buffer);
            // Advance index for next request (round-robin)
            currentKeyIndex = (keyIndex + 1) % keys.length;
            return tmpPath;

        } catch (e: any) {
            console.error('TTS generation failed:', e.message);
            return null;
        }
    }

    console.error('All ElevenLabs keys exhausted.');
    return null;
}
