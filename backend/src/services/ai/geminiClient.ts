import { GoogleGenAI, Schema } from '@google/genai';
import { env } from '../../config/env.js';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function isAiConfigured(): boolean {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 0);
}

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  if (msg.includes('resource_exhausted') || msg.includes('quota')) {
    return false;
  }
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('econnreset')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateGeminiText(params: {
  systemInstruction: string;
  prompt: string;
  timeoutMs?: number;
  maxRetries?: number;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<string> {
  const client = getGenAIClient();
  if (!client) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const timeoutMs = params.timeoutMs ?? 6000;
  const maxRetries = params.maxRetries ?? 1;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await client.models.generateContent({
        model: env.GEMINI_MODEL,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          temperature: params.temperature ?? 0.2,
          maxOutputTokens: params.maxOutputTokens ?? 256,
          abortSignal: controller.signal,
        },
      });
      clearTimeout(timer);
      const text = response.text?.trim();
      if (!text) {
        throw new Error('Gemini returned empty response');
      }
      return text;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries && isRetryableError(err)) {
        await sleep(300 * (attempt + 1));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini request failed');
}

export async function generateGeminiJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  timeoutMs?: number;
  maxRetries?: number;
}): Promise<T> {
  const client = getGenAIClient();
  if (!client) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const timeoutMs = params.timeoutMs ?? 7000;
  const maxRetries = params.maxRetries ?? 1;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await client.models.generateContent({
        model: env.GEMINI_MODEL,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          temperature: 0,
          maxOutputTokens: 256,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
          abortSignal: controller.signal,
        },
      });
      clearTimeout(timer);
      const raw = response.text?.trim();
      if (!raw) {
        throw new Error('Gemini returned empty JSON response');
      }
      return JSON.parse(raw) as T;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries && isRetryableError(err)) {
        await sleep(300 * (attempt + 1));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini structured JSON request failed');
}
