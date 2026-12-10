import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecodoClient } from './client.js';
import { Target } from './generated/targets.js';
import { jsonResponse, mockFetch } from './schema/test-helpers.js';

const scrapeParams = {
  target: Target.Universal,
  url: 'https://example.com',
} as const;

describe('DecodoClient transport selection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('routes a token to scraper-api over v2/v3', async () => {
    const urls: string[] = [];

    mockFetch((input) => {
      urls.push(String(input));
      return jsonResponse({ results: [] });
    });

    const client = new DecodoClient({ webScrapingApi: { token: 'test-token' } });
    await client.webScrapingApi.scrape(scrapeParams);
    await client.webScrapingApi.getStatus('task-1');

    expect(urls).toEqual([
      'https://scraper-api.decodo.com/v2/scrape',
      'https://scraper-api.decodo.com/v3/task/task-1',
    ]);
  });

  it('routes an apiKey to data.decodo.com over v1', async () => {
    const urls: string[] = [];

    mockFetch((input) => {
      urls.push(String(input));
      return jsonResponse({ results: [] });
    });

    const client = new DecodoClient({ webScrapingApi: { apiKey: 'test-key' } });
    await client.webScrapingApi.scrape(scrapeParams);
    await client.webScrapingApi.getStatus('task-1');

    expect(urls).toEqual([
      'https://data.decodo.com/v1/scrape',
      'https://data.decodo.com/v1/task/task-1',
    ]);
  });

  it('sends token requests to a custom baseUrl with the scraper-api routes', async () => {
    const urls: string[] = [];

    mockFetch((input) => {
      urls.push(String(input));
      return jsonResponse({ results: [] });
    });

    const client = new DecodoClient({
      webScrapingApi: { token: 'test-token', baseUrl: 'https://stage-scraper-api.example/' },
    });
    await client.webScrapingApi.scrape(scrapeParams);
    await client.webScrapingApi.getStatus('task-1');

    expect(urls).toEqual([
      'https://stage-scraper-api.example/v2/scrape',
      'https://stage-scraper-api.example/v3/task/task-1',
    ]);
  });

  it('sends apiKey requests to a custom baseUrl with the data API routes', async () => {
    const urls: string[] = [];

    mockFetch((input) => {
      urls.push(String(input));
      return jsonResponse({ results: [] });
    });

    const client = new DecodoClient({
      webScrapingApi: { apiKey: 'test-key', baseUrl: 'https://stage-data.example' },
    });
    await client.webScrapingApi.scrape(scrapeParams);

    expect(urls).toEqual(['https://stage-data.example/v1/scrape']);
  });

  it('throws when baseUrl is not a URL', () => {
    expect(
      () => new DecodoClient({ webScrapingApi: { apiKey: 'test-key', baseUrl: 'stage-data' } }),
    ).toThrow(/baseUrl must be a valid URL/);
  });

  it('throws when both token and apiKey are provided', () => {
    expect(
      () =>
        new DecodoClient({
          // @ts-expect-error the public type already forbids both at once
          webScrapingApi: { token: 'test-token', apiKey: 'test-key' },
        }),
    ).toThrow(/either token or apiKey/);
  });

  it('throws when neither token nor apiKey is provided', () => {
    expect(
      // @ts-expect-error one credential is required
      () => new DecodoClient({ webScrapingApi: {} }),
    ).toThrow(/webScrapingApi requires/);
  });

  it('throws when token is an empty string', () => {
    expect(
      () => new DecodoClient({ webScrapingApi: { token: '' } }),
    ).toThrow(/token must be a non-empty string/);
  });

  it('throws when apiKey is an empty string', () => {
    expect(
      () => new DecodoClient({ webScrapingApi: { apiKey: '' } }),
    ).toThrow(/apiKey must be a non-empty string/);
  });

  it('throws when token is only whitespace', () => {
    expect(
      () => new DecodoClient({ webScrapingApi: { token: '   ' } }),
    ).toThrow(/token must be a non-empty string/);
  });

  it('throws when apiKey is only whitespace', () => {
    expect(
      () => new DecodoClient({ webScrapingApi: { apiKey: '   ' } }),
    ).toThrow(/apiKey must be a non-empty string/);
  });
});

describe('DecodoClient integration client header', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const sentClientHeaders = async (
    integrationClient?: string,
  ): Promise<Array<[string, string | undefined]>> => {
    const sent: Array<[string, string | undefined]> = [];

    mockFetch((input, init) => {
      const path = new URL(String(input)).pathname;
      const headers = init?.headers as Record<string, string>;
      sent.push([`${init?.method} ${path}`, headers['x-integration-client']]);
      return jsonResponse({ crawl_id: 'crawl-1', status: 'completed' });
    });

    const { webScrapingApi } = new DecodoClient({
      webScrapingApi: { apiKey: 'test-key', integrationClient },
    });
    await webScrapingApi.scrape(scrapeParams);
    await webScrapingApi.scrapeAsync(scrapeParams);
    await webScrapingApi.getStatus('task-1');
    await webScrapingApi.search({ query: 'coffee' });
    await webScrapingApi.map({ url: 'https://example.com' });
    await webScrapingApi.startCrawl({ url: 'https://example.com' });
    await webScrapingApi.getCrawlStatus('crawl-1');
    await webScrapingApi.flows.call('search', { query: 'coffee' });

    return sent;
  };

  const requests = [
    'POST /v1/scrape',
    'POST /v1/task',
    'GET /v1/task/task-1',
    'POST /v1/search',
    'POST /v1/map',
    'POST /v1/crawl',
    'GET /v1/crawl/crawl-1/status',
    'POST /v1/search',
  ];

  it('sends x-integration-client on scrape, task, search, map and crawl requests', async () => {
    const sent = await sentClientHeaders('claude-code');

    expect(sent).toEqual(requests.map((request) => [request, 'claude-code']));
  });

  it('sends no x-integration-client when the option is unset', async () => {
    const sent = await sentClientHeaders();

    expect(sent).toEqual(requests.map((request) => [request, undefined]));
  });

  it('sends the header for a token client too', async () => {
    let header: string | undefined;

    mockFetch((_input, init) => {
      header = (init?.headers as Record<string, string>)['x-integration-client'];
      return jsonResponse({ results: [] });
    });

    const client = new DecodoClient({
      webScrapingApi: { token: 'test-token', integrationClient: 'cursor' },
    });
    await client.webScrapingApi.scrape(scrapeParams);

    expect(header).toBe('cursor');
  });
});
