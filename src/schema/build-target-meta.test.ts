import { describe, expect, it } from 'vitest';
import { buildTargetMeta } from './build-target-meta.js';
import type { IrTarget } from './types.js';

describe('buildTargetMeta', () => {
  it('builds group, response_format, and parameter names excluding target', () => {
    const targets: Record<string, IrTarget> = {
      google_search: {
        group: 'Google',
        response_format: 'json',
        parameter_schema: {
          type: 'object',
          properties: {
            target: { type: 'string', const: 'google_search' },
            query: { type: 'string' },
            parse: { type: 'boolean' },
          },
          required: ['target', 'query'],
        },
      },
    };

    const meta = buildTargetMeta(targets);

    expect(meta.get('google_search')).toEqual({
      group: 'Google',
      response_format: 'json',
      parameters: ['query', 'parse'],
    });
  });

  it('marks a target the IR flags as async only', () => {
    const targets: Record<string, IrTarget> = {
      bing_ai_mode: {
        group: 'AI Tools',
        response_format: 'json',
        async_only: true,
        parameter_schema: {
          type: 'object',
          properties: {
            target: { type: 'string', const: 'bing_ai_mode' },
            prompt: { type: 'string' },
          },
          required: ['target'],
        },
      },
    };

    expect(buildTargetMeta(targets).get('bing_ai_mode')).toEqual({
      group: 'AI Tools',
      response_format: 'json',
      async_only: true,
      parameters: ['prompt'],
    });
  });
});
