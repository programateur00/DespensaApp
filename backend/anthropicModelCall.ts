import type { ModelCall } from '../src/core/labelReader';

/**
 * SOLO BACKEND. La clave de API nunca debe ir dentro de la app móvil: el móvil manda la foto
 * a tu backend y este llama al modelo. Implementa el tipo `ModelCall` que espera `readNutritionLabel`.
 */
export function createAnthropicModelCall(opts: {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): ModelCall {
  const doFetch = opts.fetchImpl ?? fetch;
  const model = opts.model ?? 'claude-sonnet-5-5';

  return async ({ imageBase64, mediaType, prompt }) => {
    const res = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': opts.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 600,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
              { type: 'text', text: prompt },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API HTTP ${res.status}`);

    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((b) => b.type === 'text')?.text;
    if (!text) throw new Error('Respuesta del modelo sin texto.');
    return text;
  };
}
