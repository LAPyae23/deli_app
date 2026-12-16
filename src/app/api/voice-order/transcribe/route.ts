import { NextResponse } from 'next/server';
import { gateway } from '@ai-sdk/gateway';
import { google } from '@ai-sdk/google';
import { generateText, transcribe } from 'ai';
import { getSession, unauthorized } from '@/lib/auth';
import { rateLimit } from '@/lib/rateLimit';
import { gatewayAvailable } from '@/lib/aiGateway';

export const maxDuration = 30;

/** Short voice clips only: ~20 s of compressed speech is well under this. */
const MAX_BYTES = 1_500_000;

/**
 * Speech-to-text models tried in order. Browsers cannot recognise Burmese
 * speech on their own (Firefox has no recognition at all), so the recording is
 * sent here and turned into text by a model that understands Burmese.
 */
const MODELS = ['google/gemini-3.5-transcribe', 'openai/gpt-4o-transcribe'] as const;

/** Gemini models (Google AI Studio key, free tier) that accept audio input. */
const GOOGLE_MODELS = ['gemini-flash-latest', 'gemini-2.5-flash'] as const;

/** The gateway is reachable but cannot be used (no access, or billing not set up). */
function gatewayUnusable(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : String(error);
  return /Authentication|Forbidden/i.test(name) || /credit card|billing|insufficient|quota/i.test(message);
}

/** Speech → text with a Google AI Studio key (no Vercel billing needed). */
async function transcribeWithGoogle(audio: Uint8Array, mediaType: string): Promise<string> {
  let lastError: unknown = null;
  for (const modelId of GOOGLE_MODELS) {
    try {
      const { text } = await generateText({
        model: google(modelId),
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(20_000),
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  'This is a customer ordering food in Yangon, in Burmese (Myanmar) or English. ' +
                  'Write down exactly what they said, in the language and script they spoke ' +
                  '(Burmese in Unicode Myanmar script). Reply with the words only, no notes. ' +
                  'If nothing is said, reply with nothing.',
              },
              { type: 'file', mediaType, data: audio },
            ],
          },
        ],
      });
      if (text.trim()) return text.trim();
    } catch (error) {
      lastError = error;
      console.warn(`voice transcribe failed on google/${modelId}`, error instanceof Error ? error.message : error);
    }
  }
  if (lastError) throw lastError;
  return '';
}

/** POST /api/voice-order/transcribe (multipart: audio=<blob>) → { success, text } */
export async function POST(request: Request) {
  const session = getSession(request);
  if (!session) return unauthorized();
  const hasGoogleKey = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);
  if (!hasGoogleKey && !gatewayAvailable(request)) {
    return NextResponse.json(
      { success: false, code: 'NO_AI', message: 'Voice recognition is not set up on this server. Please type your order.' },
      { status: 503 }
    );
  }

  const limit = await rateLimit(`voice-transcribe:${session.userId}`, 20, 10 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, message: `Too many voice orders. Try again in ${limit.retryAfterSec}s or type it.` },
      { status: 429 }
    );
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get('audio');
  if (!(file instanceof Blob) || file.size === 0) {
    return NextResponse.json({ success: false, message: 'No recording received' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ success: false, message: 'Recording is too long. Keep it under 20 seconds.' }, { status: 413 });
  }
  if (!/^audio\//.test(file.type || 'audio/webm')) {
    return NextResponse.json({ success: false, message: 'Not an audio recording' }, { status: 415 });
  }

  const audio = new Uint8Array(await file.arrayBuffer());
  const mediaType = (file.type || 'audio/webm').split(';')[0];

  if (hasGoogleKey) {
    try {
      const text = await transcribeWithGoogle(audio, mediaType);
      if (text) return NextResponse.json({ success: true, text: text.slice(0, 500), model: 'google' });
      return NextResponse.json(
        { success: false, message: 'Did not hear an order. Speak a little closer to the mic, or type it.' },
        { status: 422 }
      );
    } catch {
      // fall through to the gateway, if any
    }
  }

  let lastError: unknown = null;
  for (const modelId of MODELS) {
    try {
      const result = await transcribe({ model: gateway.transcription(modelId), audio, maxRetries: 1 });
      const text = String(result.text || '').trim();
      if (text) return NextResponse.json({ success: true, text: text.slice(0, 500), model: modelId });
    } catch (error) {
      lastError = error;
      console.warn(`voice transcribe failed on ${modelId}`, error instanceof Error ? `${error.name}: ${error.message}` : error);
      // No access to the gateway (or its billing is not set up): the next model will not help.
      if (gatewayUnusable(error)) {
        return NextResponse.json(
          { success: false, code: 'NO_AI', message: 'Voice recognition is not set up on this server yet. Please type your order.' },
          { status: 503 }
        );
      }
    }
  }
  if (lastError) console.error('voice transcribe: all models failed');
  return NextResponse.json(
    { success: false, message: 'Could not make out what you said. Speak a little closer to the mic, or type it.' },
    { status: 422 }
  );
}
