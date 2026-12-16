import { NextResponse } from 'next/server';
import { gateway } from '@ai-sdk/gateway';
import { transcribe } from 'ai';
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

/** POST /api/voice-order/transcribe (multipart: audio=<blob>) → { success, text } */
export async function POST(request: Request) {
  const session = getSession(request);
  if (!session) return unauthorized();
  if (!gatewayAvailable(request)) {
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
  let lastError: unknown = null;
  for (const modelId of MODELS) {
    try {
      const result = await transcribe({ model: gateway.transcription(modelId), audio, maxRetries: 1 });
      const text = String(result.text || '').trim();
      if (text) return NextResponse.json({ success: true, text: text.slice(0, 500), model: modelId });
    } catch (error) {
      lastError = error;
      const name = error instanceof Error ? error.name : '';
      console.warn(`voice transcribe failed on ${modelId}`, name, error instanceof Error ? error.message : error);
      // No access to the gateway at all: trying the next model will not help.
      if (/Authentication|Forbidden/i.test(name)) {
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
