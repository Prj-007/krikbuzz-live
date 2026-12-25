/**
 * Asks a language model for a JSON object. Returns null whenever that fails (no key,
 * quota, timeout, bad JSON), so every caller must have an answer that works without AI.
 */
export function createLlm({ providers, backgroundPerDay, fetch = globalThis.fetch }) {
  const pausedUntil = new Map(); // provider name -> time
  let day = '';
  let backgroundCalls = 0;

  function backgroundAllowed() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) [day, backgroundCalls] = [today, 0];
    return backgroundCalls < backgroundPerDay;
  }

  async function callProvider(provider, { system, data, maxTokens }, timeoutMs) {
    const res = await fetch(provider.url, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.key}` },
      body: JSON.stringify({
        model: provider.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify(data) },
        ],
        response_format: { type: 'json_object' },
        max_tokens: maxTokens,
        ...provider.extra,
      }),
    });
    if (!res.ok) {
      // Quota or bad key: leave this provider alone for a while and use the next one
      const pause = res.status === 429 ? Number(res.headers.get('retry-after')) || 60 : res.status < 500 ? 600 : 15;
      pausedUntil.set(provider.name, Date.now() + pause * 1000);
      throw new Error(`HTTP ${res.status}`);
    }
    const body = await res.json();
    const text = body.choices?.[0]?.message?.content ?? '';
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  }

  return {
    enabled: providers.length > 0,

    async json(request, { timeoutMs = 4000, background = false } = {}) {
      if (background) {
        if (!providers.length || !backgroundAllowed()) return null;
        backgroundCalls += 1;
      }
      const deadline = Date.now() + timeoutMs;
      for (const provider of providers) {
        const left = deadline - Date.now();
        if (left < 300) break;
        if ((pausedUntil.get(provider.name) ?? 0) > Date.now()) continue;
        try {
          return await callProvider(provider, request, left);
        } catch (error) {
          console.warn(`llm ${provider.name}: ${error.message}`);
        }
      }
      return null;
    },
  };
}

/** True if every number written in digits in `text` is one of `allowed`. */
export function numbersAreFrom(text, allowed) {
  const known = new Set(allowed.map(Number));
  return (text.match(/\d+(\.\d+)?/g) ?? []).every((n) => known.has(Number(n)));
}
