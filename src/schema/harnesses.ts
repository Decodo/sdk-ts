import type { DecodoSchema, FlowSchema, IrHarness } from './types.js';

export type HarnessSignals = {
  userAgent?: string;
  clientInfoName?: string;
  env?: Record<string, string | undefined>;
};

type MarkerField = Exclude<keyof IrHarness, 'name'>;

const MARKER_FIELDS = [
  'userAgentPrefixes',
  'clientInfoNames',
  'envVariables',
] as const satisfies readonly MarkerField[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const readHarness = (entry: unknown): IrHarness | undefined => {
  if (!isRecord(entry) || !isText(entry.name)) {
    return undefined;
  }

  const harness: IrHarness = { name: entry.name };

  for (const field of MARKER_FIELDS) {
    const markers = entry[field];
    if (markers === undefined) {
      continue;
    }
    if (!Array.isArray(markers) || !markers.every(isText)) {
      return undefined;
    }
    harness[field] = markers;
  }

  return harness;
};

export const readHarnesses = (table: unknown): IrHarness[] => {
  if (!Array.isArray(table)) {
    return [];
  }

  return table
    .map(readHarness)
    .filter((harness): harness is IrHarness => harness !== undefined);
};

const harnessesOf = (schema: DecodoSchema): IrHarness[] => {
  try {
    return readHarnesses((schema as Partial<FlowSchema>).getHarnesses?.());
  } catch {
    return [];
  }
};

const setVariablesOf = (env: HarnessSignals['env']): Set<string> =>
  new Set(
    Object.entries(isRecord(env) ? env : {})
      .filter(([, value]) => isText(value))
      .map(([variable]) => variable.toLowerCase()),
  );

export const detectHarness = (
  signals: HarnessSignals,
  schema: DecodoSchema,
): string | undefined => {
  const harnesses = harnessesOf(schema);
  const userAgent = isText(signals.userAgent)
    ? signals.userAgent.toLowerCase()
    : undefined;
  const clientInfoName = isText(signals.clientInfoName)
    ? signals.clientInfoName.toLowerCase()
    : undefined;
  const setVariables = setVariablesOf(signals.env);

  const matchers: Array<(harness: IrHarness) => boolean | undefined> = [
    (harness) =>
      userAgent !== undefined &&
      harness.userAgentPrefixes?.some((prefix) =>
        userAgent.startsWith(prefix.toLowerCase()),
      ),
    (harness) =>
      clientInfoName !== undefined &&
      harness.clientInfoNames?.some(
        (name) => name.toLowerCase() === clientInfoName,
      ),
    (harness) =>
      harness.envVariables?.some((variable) =>
        setVariables.has(variable.toLowerCase()),
      ),
  ];

  for (const matches of matchers) {
    const found = harnesses.find(matches);
    if (found) {
      return found.name;
    }
  }

  return undefined;
};
