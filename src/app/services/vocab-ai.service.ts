import { Injectable, inject } from '@angular/core';
import { StorageService } from './storage.service';

export interface VocabAiResult {
  correct: string;
  distractors: string[];
}

@Injectable({
  providedIn: 'root',
})
export class VocabAiService {
  private readonly storage = inject(StorageService);

  async fetchDefinitions(word: string): Promise<VocabAiResult | null> {
    const prompt =
      `Para la palabra española "${word}", devuelve SOLO un JSON válido sin markdown con este formato: ` +
      `{"correct":"definición infantil corta y sencilla para una niña de 6 años sin repetir la palabra",` +
      `"distractors":["definición corta falsa 1 de la misma categoría gramatical (ej. otro sustantivo, verbo o adjetivo)",` +
      `"definición corta falsa 2 de la misma categoría gramatical"]}`;

    const apiKey = this.storage.aiApiKey();

    try {
      let rawText = '';

      if (apiKey.startsWith('AIza')) {
        rawText = await this.callGemini(apiKey, prompt);
      } else if (apiKey.startsWith('gsk_')) {
        rawText = await this.callOpenAiCompatible(
          'https://api.groq.com/openai/v1/chat/completions',
          apiKey,
          'llama-3.3-70b-versatile',
          prompt
        );
      } else if (apiKey.startsWith('sk-')) {
        rawText = await this.callOpenAiCompatible(
          'https://api.openai.com/v1/chat/completions',
          apiKey,
          'gpt-5.4-nano',
          prompt
        );
      } else if (apiKey) {
        rawText = await this.callOpenAiCompatible(
          'https://gen.pollinations.ai/v1/chat/completions',
          apiKey,
          'openai',
          prompt
        );
      } else {
        rawText = await this.callLegacyPollinations(prompt);
      }

      if (!rawText || rawText.includes('Free limit reached')) {
        return null;
      }

      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;

      const parsed = JSON.parse(jsonMatch[0]) as Partial<VocabAiResult>;
      const correct = typeof parsed.correct === 'string' ? parsed.correct.trim() : '';
      const distractors = Array.isArray(parsed.distractors)
        ? parsed.distractors
            .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
            .map((d) => d.trim())
            .filter((d) => d !== correct)
        : [];

      if (!correct || distractors.length < 2) {
        return null;
      }

      return {
        correct,
        distractors: distractors.slice(0, 2),
      };
    } catch {
      return null;
    }
  }

  private async callGemini(apiKey: string, prompt: string): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    });
    if (!response.ok) return '';
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (data.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim();
  }

  private async callOpenAiCompatible(
    endpoint: string,
    apiKey: string,
    model: string,
    prompt: string
  ): Promise<string> {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!response.ok) return '';
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return (data.choices?.[0]?.message?.content ?? '').trim();
  }

  private async callLegacyPollinations(prompt: string): Promise<string> {
    const response = await fetch('https://text.pollinations.ai/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!response.ok) return '';
    return (await response.text()).trim();
  }
}
