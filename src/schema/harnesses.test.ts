import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BundledSchema } from './bundled-schema.js';
import { detectHarness, readHarnesses } from './harnesses.js';
import { RemoteSchema } from './remote-schema.js';
import type { DecodoSchema } from './types.js';
import minimalIr from './__fixtures__/minimal-ir.json';

const schemaWith = (harnesses: unknown): DecodoSchema =>
  ({ getHarnesses: () => harnesses }) as unknown as DecodoSchema;

const table = [
  {
    name: 'alpha',
    userAgentPrefixes: ['Alpha-Agent'],
    clientInfoNames: ['alpha-client'],
  },
  {
    name: 'beta',
    userAgentPrefixes: ['beta/'],
    clientInfoNames: ['beta-client'],
    envVariables: ['BETA_SESSION'],
  },
];

const loadRemote = async (ir: unknown): Promise<RemoteSchema> => {
  const dir = mkdtempSync(join(tmpdir(), 'decodo-harness-test-'));
  const path = join(dir, 'ir.json');
  try {
    writeFileSync(path, JSON.stringify(ir));
    return await RemoteSchema.load({ url: pathToFileURL(path).href });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('detectHarness with the bundled IR', () => {
  const schema = BundledSchema.shared;

  it('returns claude-code for env CLAUDECODE=1', () => {
    expect(detectHarness({ env: { CLAUDECODE: '1' } }, schema)).toBe(
      'claude-code',
    );
  });

  it('returns claude for user agent Claude-User', () => {
    expect(detectHarness({ userAgent: 'Claude-User' }, schema)).toBe('claude');
  });

  it('returns nothing on no match', () => {
    expect(
      detectHarness(
        {
          userAgent: 'python-requests/2.32',
          clientInfoName: 'my-client',
          env: { PATH: '/usr/bin' },
        },
        schema,
      ),
    ).toBeUndefined();
    expect(detectHarness({}, schema)).toBeUndefined();
  });
});

describe('detectHarness', () => {
  it('matches a user agent by prefix', () => {
    expect(
      detectHarness({ userAgent: 'beta/1.2.3 (cli)' }, schemaWith(table)),
    ).toBe('beta');
    expect(
      detectHarness({ userAgent: 'not-beta/1.2.3' }, schemaWith(table)),
    ).toBeUndefined();
  });

  it('matches a clientInfo name exactly', () => {
    expect(
      detectHarness({ clientInfoName: 'alpha-client' }, schemaWith(table)),
    ).toBe('alpha');
    expect(
      detectHarness({ clientInfoName: 'alpha-client-2' }, schemaWith(table)),
    ).toBeUndefined();
  });

  it('matches markers without regard to case', () => {
    const schema = schemaWith(table);

    expect(detectHarness({ userAgent: 'BETA/1.2.3' }, schema)).toBe('beta');
    expect(detectHarness({ userAgent: 'alpha-agent' }, schema)).toBe('alpha');
    expect(detectHarness({ clientInfoName: 'Alpha-Client' }, schema)).toBe(
      'alpha',
    );
    expect(detectHarness({ env: { beta_session: '1' } }, schema)).toBe('beta');
    expect(
      detectHarness({ userAgent: 'cursor/1.0' }, BundledSchema.shared),
    ).toBe('cursor');
  });

  it('ignores an env variable that is unset or empty', () => {
    expect(
      detectHarness({ env: { BETA_SESSION: '' } }, schemaWith(table)),
    ).toBeUndefined();
    expect(
      detectHarness({ env: { BETA_SESSION: undefined } }, schemaWith(table)),
    ).toBeUndefined();
  });

  it('prefers the user agent, then the clientInfo name, then env', () => {
    expect(
      detectHarness(
        {
          userAgent: 'Alpha-Agent',
          clientInfoName: 'beta-client',
          env: { BETA_SESSION: '1' },
        },
        schemaWith(table),
      ),
    ).toBe('alpha');
    expect(
      detectHarness(
        {
          userAgent: 'curl/8',
          clientInfoName: 'alpha-client',
          env: { BETA_SESSION: '1' },
        },
        schemaWith(table),
      ),
    ).toBe('alpha');
  });

  it('picks up a harness added to the table with no code change', () => {
    const extended = [...table, { name: 'gamma', envVariables: ['GAMMA'] }];

    expect(detectHarness({ env: { GAMMA: 'yes' } }, schemaWith(extended))).toBe(
      'gamma',
    );
  });

  it('returns nothing when the schema has no table', () => {
    const noTable = {} as unknown as DecodoSchema;

    expect(detectHarness({ env: { CLAUDECODE: '1' } }, noTable)).toBeUndefined();
  });

  it.each([
    ['not a list', { alpha: {} }],
    ['null', null],
    ['a string', 'alpha'],
  ])('returns nothing when the table is %s', (_label, harnesses) => {
    expect(
      detectHarness({ userAgent: 'Alpha-Agent' }, schemaWith(harnesses)),
    ).toBeUndefined();
  });

  it.each([
    ['no name', { userAgentPrefixes: ['x/'] }],
    ['a numeric name', { name: 7, userAgentPrefixes: ['x/'] }],
    ['markers that are not a list', { name: 'x', userAgentPrefixes: 'x/' }],
    ['a marker that is not a string', { name: 'x', userAgentPrefixes: [1] }],
    ['an empty marker', { name: 'x', userAgentPrefixes: [''] }],
    ['a null entry', null],
    ['a renamed marker list', { name: 'x', uaPrefixes: ['x/'] }],
  ])('skips an entry with %s and keeps the rest', (_label, entry) => {
    const schema = schemaWith([entry, ...table]);

    expect(detectHarness({ userAgent: 'x/1' }, schema)).toBeUndefined();
    expect(detectHarness({ userAgent: 'beta/1' }, schema)).toBe('beta');
  });

  it('returns nothing when the schema throws', () => {
    const throwing = {
      getHarnesses: () => {
        throw new Error('boom');
      },
    } as unknown as DecodoSchema;

    expect(detectHarness({ userAgent: 'beta/1' }, throwing)).toBeUndefined();
  });
});

describe('readHarnesses', () => {
  it('keeps only the marker lists an entry has', () => {
    expect(readHarnesses([{ name: 'gamma', envVariables: ['GAMMA'] }])).toEqual([
      { name: 'gamma', envVariables: ['GAMMA'] },
    ]);
  });
});

describe('RemoteSchema harnesses', () => {
  it('reads the table of the loaded IR', async () => {
    const schema = await loadRemote({ ...minimalIr, harnesses: table });

    expect(schema.getHarnesses()).toEqual(table);
    expect(detectHarness({ env: { BETA_SESSION: '1' } }, schema)).toBe('beta');
  });

  it('detects nothing from an IR without the table', async () => {
    const schema = await loadRemote(minimalIr);

    expect(schema.getHarnesses()).toEqual([]);
    expect(detectHarness({ env: { CLAUDECODE: '1' } }, schema)).toBeUndefined();
  });

  it('skips a malformed entry of the loaded IR', async () => {
    const schema = await loadRemote({
      ...minimalIr,
      harnesses: [{ name: 'broken', envVariables: 'BROKEN' }, ...table],
    });

    expect(schema.getHarnesses()).toEqual(table);
    expect(detectHarness({ env: { BROKEN: '1' } }, schema)).toBeUndefined();
  });
});
