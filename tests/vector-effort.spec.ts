import { test, expect } from '@playwright/test';
import { effectiveEffort, providerSettings, compatibleProvider } from '../src/lib/server/vector/provider';

// Защита от регрессии: глубина задаётся владельцем и не меняется этапом молча.
test('глубина одна и задаётся владельцем', () => {
  // владелец не задал глубину — провайдер работает по умолчанию
  expect(effectiveEffort({})).toBeUndefined();
  expect(effectiveEffort({}, true)).toBeUndefined();

  // выбор владельца сохраняется
  expect(effectiveEffort({ reasoningEffort: 'medium' })).toBe('medium');
  expect(effectiveEffort({ reasoningEffort: 'high' })).toBe('high');
  expect(effectiveEffort({ reasoningEffort: 'none' })).toBe('none');

  // повтор после ошибки формата не дороже low и не выше выбора владельца
  expect(effectiveEffort({ reasoningEffort: 'high' }, true)).toBe('low');
  expect(effectiveEffort({ reasoningEffort: 'medium' }, true)).toBe('low');
  expect(effectiveEffort({ reasoningEffort: 'minimal' }, true)).toBe('minimal');
  expect(effectiveEffort({ reasoningEffort: 'none' }, true)).toBe('none');
});

test('запрос провайдера не занижает reasoning_effort владельца', async () => {
  const saved = { ...process.env };
  const originalFetch = globalThis.fetch;
  const bodies: Record<string, unknown>[] = [];
  try {
    Object.assign(process.env, {
      INTRA_VECTOR_ENDPOINT: 'https://mock.invalid/v1/chat/completions',
      INTRA_VECTOR_KEY: 'test-only-not-a-real-key', INTRA_VECTOR_MODEL: 'test-model',
      INTRA_VECTOR_INPUT_RUB_PER_MILLION: '0', INTRA_VECTOR_OUTPUT_RUB_PER_MILLION: '0',
      INTRA_VECTOR_MONTHLY_RUB: '0', INTRA_VECTOR_REASONING_EFFORT: 'high'
    });
    globalThis.fetch = async (_target, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
    };
    const config = providerSettings();
    expect(config.configured).toBe(true);
    const provider = compatibleProvider(config);
    await provider.complete({ role: 'extract', model: 'test-model', maxOutput: 1200, system: 's', data: {} });
    expect(bodies[0]).toMatchObject({ reasoning_effort: 'high' });
    await provider.complete({ role: 'critique', model: 'test-model', maxOutput: 1600, system: 's', data: {}, recovery: true });
    expect(bodies[1]).toMatchObject({ reasoning_effort: 'low' });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (saved[key] === undefined) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
