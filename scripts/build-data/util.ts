import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const CACHE_DIR = path.join(ROOT, '.cache');
export const OUT_DIR = path.join(ROOT, 'public', 'data');

/** When true, only cached responses are used (no network). */
export const OFFLINE = process.argv.includes('--offline');
/** When true, cached responses are ignored and refetched. */
export const REFRESH = process.argv.includes('--refresh');

const USER_AGENT = 'TexasPublicHuntingGuide-data-builder/0.1 (+https://github.com/)';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function log(...args: unknown[]) {
  console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args);
}

export function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function cachePath(kind: string, key: string, ext: string) {
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 16);
  return path.join(CACHE_DIR, kind, `${hash}.${ext}`);
}

interface FetchOpts {
  /** Delay before the network request (rate limiting). */
  throttleMs?: number;
  retries?: number;
  /** Treat the response as stale-able; cached copy used unless --refresh. */
  cache?: boolean;
  /** Refetch when the cached copy is older than this (live data such as lake levels). */
  maxAgeMs?: number;
  headers?: Record<string, string>;
}

let lastRequestAt = 0;

function fresh(file: string, maxAgeMs?: number): boolean {
  return maxAgeMs === undefined || Date.now() - statSync(file).mtimeMs < maxAgeMs;
}

async function rawFetch(url: string, opts: FetchOpts): Promise<Response> {
  const retries = opts.retries ?? 4;
  let attempt = 0;
  for (;;) {
    const wait = (opts.throttleMs ?? 250) - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...(opts.headers ?? {}) },
        signal: AbortSignal.timeout(120_000),
      });
      if (res.status === 429 || res.status >= 500) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res;
    } catch (err) {
      attempt++;
      if (attempt > retries) throw new Error(`Failed to fetch ${url}: ${String(err)}`);
      const backoff = Math.min(60_000, 2_000 * 2 ** attempt);
      log(`  retry ${attempt}/${retries} in ${backoff / 1000}s (${String(err)})`);
      await sleep(backoff);
    }
  }
}

/** Fetch JSON with an on-disk cache so the pipeline can be re-run quickly and offline. */
export async function fetchJson<T = any>(url: string, opts: FetchOpts = {}): Promise<T> {
  const file = cachePath('json', url, 'json');
  if (existsSync(file) && (OFFLINE || ((opts.cache ?? true) && !REFRESH && fresh(file, opts.maxAgeMs)))) {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  }
  if (OFFLINE) throw new Error(`Offline and not cached: ${url}`);
  const retries = opts.retries ?? 4;
  for (let attempt = 0; ; attempt++) {
    const res = await rawFetch(url, opts);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Invalid JSON from ${url}: ${text.slice(0, 200)}`);
    }
    // ArcGIS reports rate limits / errors inside a 200 response.
    if (data && typeof data === 'object' && data.error) {
      const code = data.error.code;
      if ((code === 429 || code === 503 || code === 504) && attempt < retries) {
        log(`  ArcGIS ${code}: ${data.error.message} — waiting 65s`);
        await sleep(65_000);
        continue;
      }
      throw new Error(`ArcGIS error for ${url}: ${JSON.stringify(data.error)}`);
    }
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
    return data as T;
  }
}

/** Fetch text (CSV, HTML) with caching. */
export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const file = cachePath('text', url, 'txt');
  if (existsSync(file) && (OFFLINE || ((opts.cache ?? true) && !REFRESH && fresh(file, opts.maxAgeMs)))) return readFile(file, 'utf8');
  if (OFFLINE) throw new Error(`Offline and not cached: ${url}`);
  const res = await rawFetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const text = await res.text();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  return text;
}

/**
 * Fetch a binary file (PDF). Returns null on 404 / non-matching content type so
 * callers can try alternate URLs. Misses are cached too.
 */
export async function fetchBinary(url: string, expectType: string, opts: FetchOpts = {}): Promise<Uint8Array | null> {
  const file = cachePath('bin', url, 'bin');
  const miss = `${file}.miss`;
  if (!REFRESH) {
    if (existsSync(file)) return new Uint8Array(await readFile(file));
    if (existsSync(miss)) return null;
  }
  if (OFFLINE) return null;
  const res = await rawFetch(url, opts);
  const type = res.headers.get('content-type') ?? '';
  await mkdir(path.dirname(file), { recursive: true });
  if (!res.ok || !type.includes(expectType)) {
    await writeFile(miss, `${res.status} ${type}`);
    return null;
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  await writeFile(file, buf);
  return buf;
}

export async function writeJson(relPath: string, data: unknown) {
  const file = path.join(OUT_DIR, relPath);
  await mkdir(path.dirname(file), { recursive: true });
  const text = JSON.stringify(data);
  await writeFile(file, text);
  log(`  wrote ${path.relative(ROOT, file)} (${(text.length / 1024).toFixed(0)} KB)`);
}

/** Title-case helper for ALL CAPS source names. */
export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Of|And|The|At|On|In)\b/g, (m) => m.toLowerCase())
    .replace(/^./, (m) => m.toUpperCase());
}

export function uniq<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}

export function compact<T>(arr: (T | null | undefined | false | '')[]): T[] {
  return arr.filter(Boolean) as T[];
}
