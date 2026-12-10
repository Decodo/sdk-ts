import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JSONSchema4 } from 'json-schema';
import * as z from 'zod';
import type { TargetMeta } from '../generated/targets.js';
import { buildTargetMeta } from './build-target-meta.js';
import { DEFAULT_IR_CACHE_PATH } from './constants.js';
import { expandPath } from './expand-path.js';
import { readHarnesses } from './harnesses.js';
import { resolveLatestIr } from './resolve-latest-ir.js';
import type {
  CachedIr,
  FlowSchema,
  IrFlow,
  IrFlowSections,
  IrHarness,
  IrKeyCheck,
  IrOperation,
  IrSurface,
  RemoteIr,
  RemoteSchemaLoadOptions,
} from './types.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isCachedIr = (value: unknown): value is CachedIr =>
  isRecord(value) &&
  typeof value.fetchedAt === 'number' &&
  typeof value.resolvedUrl === 'string' &&
  isRecord(value.ir) &&
  typeof value.ir.version === 'string';

const readCachedIr = (cachePath: string): CachedIr | null => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(cachePath, 'utf-8'));
    return isCachedIr(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const isCacheFresh = (cached: CachedIr, ttlMs?: number): boolean => {
  if (ttlMs === undefined) {
    return true;
  }
  return Date.now() - cached.fetchedAt < ttlMs;
};

const isFileUrl = (url: string): boolean => url.startsWith('file:');

const fetchIr = async (url: string): Promise<RemoteIr> => {
  if (isFileUrl(url)) {
    return JSON.parse(readFileSync(fileURLToPath(url), 'utf-8')) as RemoteIr;
  }

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch IR from ${url}: HTTP ${res.status}`);
  }

  return (await res.json()) as RemoteIr;
};

const writeCachedIr = (cachePath: string, cached: CachedIr): void => {
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, JSON.stringify(cached, null, 2));
  } catch {
    return;
  }
};

const resolveIrUrl = async (
  config: RemoteSchemaLoadOptions,
): Promise<{ url: string; version?: string }> => {
  if (config.url) {
    return { url: config.url };
  }

  const latest = await resolveLatestIr();
  return { url: latest.url, version: latest.version };
};

const isCacheOf = (cached: CachedIr, url: string | undefined): boolean =>
  url ? cached.resolvedUrl === url : cached.latest === true;

const refreshIr = async (
  config: RemoteSchemaLoadOptions,
  cachePath: string,
  cached: CachedIr | null,
): Promise<RemoteIr> => {
  const resolved = await resolveIrUrl(config);

  if (
    cached?.resolvedUrl === resolved.url &&
    cached.ir.version === resolved.version
  ) {
    writeCachedIr(cachePath, {
      ...cached,
      fetchedAt: Date.now(),
      latest: !config.url,
    });
    return cached.ir;
  }

  const ir = await fetchIr(resolved.url);
  writeCachedIr(cachePath, {
    fetchedAt: Date.now(),
    resolvedUrl: resolved.url,
    latest: !config.url,
    ir,
  });
  return ir;
};

const loadIr = async (config: RemoteSchemaLoadOptions): Promise<RemoteIr> => {
  if (config.url && isFileUrl(config.url)) {
    return fetchIr(config.url);
  }

  const cachePath = expandPath(config.cachePath ?? DEFAULT_IR_CACHE_PATH);
  const cached = readCachedIr(cachePath);
  const usable = cached && isCacheOf(cached, config.url) ? cached : null;

  if (
    usable &&
    (config.url ||
      (config.ttlMs !== undefined && isCacheFresh(usable, config.ttlMs)))
  ) {
    return usable.ir;
  }

  try {
    return await refreshIr(config, cachePath, cached);
  } catch (error) {
    if (!usable) {
      throw error;
    }

    const message = error instanceof Error ? error.message : String(error);
    process.emitWarning(
      `Could not refresh the Decodo IR (${message}); using the cached copy.`,
    );
    return usable.ir;
  }
};

const flowSectionsOf = (ir: RemoteIr): IrFlowSections => ({
  operations: ir.operations ?? {},
  flows: ir.flows ?? {},
  surfaces: ir.surfaces ?? {},
  keyCheck: ir.keyCheck,
  harnesses: readHarnesses(ir.harnesses),
});

const buildRequestSchemas = (ir: RemoteIr): Map<string, z.ZodType> => {
  const schemas = new Map<string, z.ZodType>();

  for (const [targetKey, target] of Object.entries(
    ir.apis.webScrapingApi.targets,
  )) {
    schemas.set(
      targetKey,
      z.fromJSONSchema(target.parameter_schema as z.core.JSONSchema.JSONSchema),
    );
  }

  return schemas;
};

const buildParameterSchemas = (ir: RemoteIr): Map<string, JSONSchema4> => {
  const schemas = new Map<string, JSONSchema4>();

  for (const [targetKey, target] of Object.entries(
    ir.apis.webScrapingApi.targets,
  )) {
    schemas.set(targetKey, target.parameter_schema);
  }

  return schemas;
};

export class RemoteSchema implements FlowSchema {
  readonly version: string;

  private readonly schemas: Map<string, z.ZodType>;
  private readonly meta: Map<string, TargetMeta>;
  private readonly parameterSchemas: Map<string, JSONSchema4>;
  private readonly sharedParameters: Record<string, unknown>;
  private readonly targetKeys: string[];
  private readonly flowSections: IrFlowSections;

  private constructor(ir: RemoteIr, schemas: Map<string, z.ZodType>) {
    this.version = ir.version;
    this.schemas = schemas;
    this.meta = buildTargetMeta(ir.apis.webScrapingApi.targets);
    this.parameterSchemas = buildParameterSchemas(ir);
    this.sharedParameters = ir.apis.webScrapingApi.parameters ?? {};
    this.targetKeys = Object.keys(ir.apis.webScrapingApi.targets);
    this.flowSections = flowSectionsOf(ir);
  }

  static async load(
    config: RemoteSchemaLoadOptions = {},
  ): Promise<RemoteSchema> {
    const ir = await loadIr(config);
    const schemas = buildRequestSchemas(ir);
    return new RemoteSchema(ir, schemas);
  }

  getRequestSchema(target: string) {
    return this.schemas.get(target);
  }

  listTargets(): string[] {
    return this.targetKeys;
  }

  getTargetMeta(target: string) {
    return this.meta.get(target);
  }

  getTargetParameterSchema(target: string): JSONSchema4 | undefined {
    return this.parameterSchemas.get(target);
  }

  getSharedParameters(): Record<string, unknown> {
    return this.sharedParameters;
  }

  getOperation(operation: string): IrOperation | undefined {
    return this.flowSections.operations[operation];
  }

  getFlow(flow: string): IrFlow | undefined {
    return this.flowSections.flows[flow];
  }

  getSurface(client: string): IrSurface | undefined {
    return this.flowSections.surfaces[client];
  }

  getKeyCheck(): IrKeyCheck | undefined {
    return this.flowSections.keyCheck;
  }

  getHarnesses(): IrHarness[] {
    return [...(this.flowSections.harnesses ?? [])];
  }
}
