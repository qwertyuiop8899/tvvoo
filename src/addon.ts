// TypeScript may not have types for stremio-addon-sdk in this workspace; use minimal typing.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment 
// @ts-ignore
import { addonBuilder, Manifest, Stream, getRouter } from 'stremio-addon-sdk';
/// <reference types="node" />
import express, { Request, Response, NextFunction } from 'express';
import { registerDonationRoutes, getDonationStream } from './donation';
import fetch from 'node-fetch';
import http from 'http';
import https from 'https';

const httpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: 100,
    maxFreeSockets: 20,
    timeout: 30000,
    keepAliveMsecs: 30000
});

const httpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: 100,
    maxFreeSockets: 20,
    timeout: 30000,
    keepAliveMsecs: 30000
});

const getAgent = (urlStr: string) => (urlStr && urlStr.startsWith('https:')) ? httpsAgent : httpAgent;
import fs from 'fs';
import path from 'path';
// @ts-ignore
import { AsyncLocalStorage } from 'async_hooks';
// @ts-ignore
import crypto from 'crypto';
import cron from 'node-cron';
// Optional external proxy wrapper 
import { isProxyEnabled, wrapStreamUrl, buildProxyUrl, buildMediaflowExtractorUrl } from './proxy';
import { getProxyConfig } from './proxy';
// EPG support (can be disabled via env)
import { EPGService } from './epg/service';
import { normalizeChannelName } from './epg/nameMap';


// Hardening: log and survive unexpected errors
process.on('uncaughtException', (err: unknown) => { try { console.error('[VAVOO] uncaughtException', err); } catch { } });
process.on('unhandledRejection', (reason: unknown) => { try { console.error('[VAVOO] unhandledRejection', reason); } catch { } });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Minimal config: countries supported and mapping to Vavoo group filters
const SUPPORTED_COUNTRIES = [
    { id: 'it', name: 'Italia', group: 'Italy' },
    { id: 'uk', name: 'United Kingdom', group: 'United Kingdom' },
    { id: 'fr', name: 'France', group: 'France' },
    { id: 'de', name: 'Germany', group: 'Germany' },
    { id: 'pt', name: 'Portugal', group: 'Portugal' },
    { id: 'es', name: 'Spain', group: 'Spain' },
    { id: 'al', name: 'Albania', group: 'Albania' },
    { id: 'tr', name: 'Turkey', group: 'Turkey' },
    { id: 'nl', name: 'Nederland', group: 'Nederland' },
    { id: 'ar', name: 'Arabia', group: 'Arabia' },
    { id: 'bk', name: 'Balkans', group: 'Balkans' },
    { id: 'ru', name: 'Russia', group: 'Russia' },
    { id: 'ro', name: 'Romania', group: 'Romania' },
    { id: 'pl', name: 'Poland', group: 'Poland' },
    { id: 'bg', name: 'Bulgaria', group: 'Bulgaria' },
];

const VAVOO_WORKER_URLS = (process.env.VAVOO_WORKER_URL || '').split(',').map((u: string) => u.trim()).filter(Boolean);
const DEFAULT_VAVOO_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Safari/537.36';
const VAVOO_API_UA = 'okhttp/4.11.0';
const VAVOO_PING_UA = 'electron-fetch/1.0 electron (+https://github.com/arantes555/electron-fetch)';
const VAVOO_RESOLVE_UA = 'MediaHubMX/2';
const VAVOO_TS_UA = 'VAVOO/2.6';
// Absolute fallback artwork used across poster/logo/background to avoid relative paths not supported by clients
const TVVOO_FALLBACK_ABS = 'https://raw.githubusercontent.com/qwertyuiop8899/tvvoo/refs/heads/main/public/tvvoo.png';
const PLACEHOLD_BG = '12052b';
const PLACEHOLD_FG = '00FFD1';
const PLACEHOLD_FONT = 'montserrat';
const PLACEHOLD_POSTER_SIZE = '600x900';
const PLACEHOLD_LOGO_SIZE = '900x270';

// Behavior flags (config via env)
const VAVOO_SET_IPLOCATION_ONLY = (process.env.VAVOO_SET_IPLOCATION_ONLY || '').toLowerCase() === 'true' || process.env.VAVOO_SET_IPLOCATION_ONLY === '1';
const VAVOO_LOG_SIG_FULL = (process.env.VAVOO_LOG_SIG_FULL || '').toLowerCase() === 'true' || process.env.VAVOO_LOG_SIG_FULL === '1';
// Native Stremio EPG data is only available for Italy
// Countries that get a programme guide (default: Italy only). Override: EPG_COUNTRIES=it,de
const EPG_COUNTRIES = new Set((process.env.EPG_COUNTRIES || 'it').split(',').map((x: string) => x.trim().toLowerCase()).filter(Boolean));
const epgOn = (id?: string | null) => !!id && EPG_COUNTRIES.has(String(id).toLowerCase());
const VAVOO_DISABLE_EPG = (process.env.VAVOO_DISABLE_EPG || process.env.EPG_DISABLED || '').toLowerCase() === 'true' || process.env.VAVOO_DISABLE_EPG === '1' || process.env.EPG_DISABLED === '1';
const VAVOO_REFRESH_WHITELIST: Set<string> | null = (() => {
    const raw = process.env.VAVOO_REFRESH_COUNTRIES || '';
    if (!raw.trim()) return null;
    const ids = raw.split(',').map((s: string) => s.trim()).filter(Boolean);
    if (!ids.length) return null;
    return new Set(ids);
})();
// Default ON: boot refresh and daily schedule; can be disabled via env with =0
const DO_BOOT_REFRESH = (process.env.VAVOO_BOOT_REFRESH || '1') !== '0';
const DO_SCHEDULE_REFRESH = (process.env.VAVOO_SCHEDULE_REFRESH || '1') !== '0';

function vdbg(...args: any[]) { if (process.env.VAVOO_DEBUG !== '0') { try { console.log('[VAVOO]', ...args); } catch { } } }

// Optional logos map loaded from disk: key `${countryId}:${cleanName.toLowerCase()}` -> logo URL
const LOGOS_FILE = path.join(__dirname, 'logos-map.json');
let logosMap: Record<string, string> = {};
function readLogosFromDisk(): Record<string, string> {
    try {
        const raw = fs.readFileSync(LOGOS_FILE, 'utf8');
        const j = JSON.parse(raw);
        if (j && typeof j === 'object') return j as Record<string, string>;
    } catch { }
    return {};
}

// Optional categories map persisted on disk: key `${countryId}:${cleanName.toLowerCase()}` -> category from M3U group-title
const CATEGORIES_FILE = path.join(__dirname, 'categories-map.json');
let categoriesMap: Record<string, string> = {};
function readCategoriesFromDisk(): Record<string, string> {
    try {
        const raw = fs.readFileSync(CATEGORIES_FILE, 'utf8');
        const j = JSON.parse(raw);
        if (j && typeof j === 'object') return j as Record<string, string>;
    } catch { }
    return {};
}

type CoverMapPayload = {
    ita_portrait_map?: Record<string, string>;
    world_portrait_map?: Record<string, string>;
    landscape_map?: Record<string, string>;
};

const COVER_MAPS_FILE_CANDIDATES = [
    path.join(__dirname, 'channel-cover-maps.generated.json'),
    path.join(__dirname, 'tvvoo-cover-maps.generated.json'),
    path.resolve(__dirname, '../src/channel-cover-maps.generated.json'),
    path.resolve(__dirname, '../src/tvvoo-cover-maps.generated.json'),
    path.resolve(__dirname, '../../.tvvoo_maps_generated.json'),
];
const ITALY_COVER_PORTRAIT_FILE = path.join(__dirname, 'cover-portrait-map.json');
const ITALY_COVER_LANDSCAPE_FILE = path.join(__dirname, 'cover-landscape-map.json');

function readCoverMapsFromDisk(): CoverMapPayload {
    for (const file of COVER_MAPS_FILE_CANDIDATES) {
        try {
            if (!fs.existsSync(file)) continue;
            const raw = fs.readFileSync(file, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed as CoverMapPayload;
        } catch { }
    }
    return {};
}

function readItalyCoverMapFromDisk(file: string): Record<string, string> {
    try {
        const raw = fs.readFileSync(file, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    } catch { }
    return {};
}

function writeMapToDisk(file: string, map: Record<string, string>): void {
    try { fs.writeFileSync(file, JSON.stringify(map, null, 2), 'utf8'); } catch { }
}

const COVER_MAPS = readCoverMapsFromDisk();
const COVERS_PORTRAIT_MAP: Record<string, string> = COVER_MAPS.ita_portrait_map || {};
const COVERS_WORLD_MAP: Record<string, string> = COVER_MAPS.world_portrait_map || {};
const COVERS_LANDSCAPE_MAP: Record<string, string> = COVER_MAPS.landscape_map || {};

let italyCoverPortraitMap: Record<string, string> = {};
let italyCoverLandscapeMap: Record<string, string> = {};

function cleanupChannelName(name: string): string {
    if (!name) return 'Unknown';
    // Remove one or more trailing dot-codes like ".c", ".s", ".b", optionally stacked (e.g., " .c .s") and trim
    // Examples: "Channel .c" -> "Channel", "Channel .s .b" -> "Channel", "Channel.s" -> "Channel"
    return name
        .replace(/\s*(\.[a-z0-9]{1,3})+$/i, '') // trailing .c/.s/etc
        .replace(/\s*\((?:\d+|[A-Za-z]{1,3})\)\s*$/i, '') // trailing "(1)" or "(D)"
        .trim();
}

function normalizeName(s: string): string {
    return (s || '')
        .toLowerCase()
        .replace(/\bhd\b|\buhd\b|\b4k\b|\btv\b|\bchannel\b|\bplus\b/g, ' ')
        .replace(/\bsports\b/g, 'sport')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalize(name: string): string {
    return name
        .toLowerCase()
        .trim()
        .replace(/&/g, ' and ')
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9\-]/g, '')
        .replace(/\-+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function deriveLandscapeFromPortrait(url?: string): string | undefined {
    if (!url) return undefined;
    return url.includes('/portrait/') ? url.replace('/portrait/', '/landscape/') : undefined;
}

function formatPlaceholderText(name: string, multiline = false): string {
    const cleaned = cleanupChannelName(name || 'TVVOO').replace(/\s+/g, ' ').trim().toUpperCase() || 'TVVOO';
    return multiline ? cleaned.split(' ').join('\\n') : cleaned;
}

function buildPlaceholdUrl(size: string, name: string, multiline = false): string {
    const text = encodeURIComponent(formatPlaceholderText(name, multiline));
    return `https://placehold.co/${size}/${PLACEHOLD_BG}/${PLACEHOLD_FG}.png?font=${PLACEHOLD_FONT}&text=${text}`;
}

function getPlaceholderPoster(name: string): string {
    return buildPlaceholdUrl(PLACEHOLD_POSTER_SIZE, name, true);
}

function getPlaceholderLogo(name: string): string {
    return buildPlaceholdUrl(PLACEHOLD_LOGO_SIZE, name, false);
}

function findGeneratedCover(map: Record<string, string>, name: string): string | undefined {
    const keys = Array.from(new Set([normalize(name), normalize(cleanupChannelName(name))])).filter(Boolean);
    for (const key of keys) {
        const exact = map[key];
        if (exact) return exact;
    }
    const suffixes = ['-1', '-2', '-3', '-d', '-mpd', '-backup'];
    for (const key of keys) {
        for (const suffix of suffixes) {
            const variant = map[`${key}${suffix}`];
            if (variant) return variant;
        }
    }
    for (const key of keys) {
        const prefix = `${key}-`;
        const variantKey = Object.keys(map).find(candidate => candidate.startsWith(prefix));
        if (variantKey) return map[variantKey];
    }
    return undefined;
}

function getWorldCoverPortrait(name: string): string | undefined {
    return findGeneratedCover(COVERS_WORLD_MAP, name);
}

function getWorldCoverLandscape(name: string): string | undefined {
    return deriveLandscapeFromPortrait(getWorldCoverPortrait(name))
        || findGeneratedCover(COVERS_LANDSCAPE_MAP, name)
        || undefined;
}

function getItalyGeneratedCoverPortrait(name: string): string | undefined {
    return findGeneratedCover(COVERS_PORTRAIT_MAP, name);
}

function getItalyGeneratedCoverLandscape(name: string): string | undefined {
    return deriveLandscapeFromPortrait(getItalyGeneratedCoverPortrait(name))
        || findGeneratedCover(COVERS_LANDSCAPE_MAP, name)
        || undefined;
}

function findBestItalyCover(map: Record<string, string>, name: string): string | undefined {
    const baseName = cleanupChannelName(name);
    const exact = map[`it:${baseName.toLowerCase()}`];
    if (exact) return exact;
    let bestUrl: string | undefined;
    let best = 0;
    const target = baseName;
    for (const [key, url] of Object.entries(map)) {
        if (!key.startsWith('it:')) continue;
        const candidate = key.slice(3);
        const score = diceSimilarity(target, candidate);
        if (score > best) { best = score; bestUrl = url; }
    }
    return best >= 0.85 ? bestUrl : undefined;
}

function getItalyCoverPortrait(name: string): string | undefined {
    return findBestItalyCover(italyCoverPortraitMap, name);
}

function getItalyCoverLandscape(name: string): string | undefined {
    return findBestItalyCover(italyCoverLandscapeMap, name)
        || deriveLandscapeFromPortrait(findBestItalyCover(italyCoverPortraitMap, name))
        || undefined;
}

// Decode base64url safely (handles '-'/'_' and missing padding) -> utf8
function fromB64UrlSafe(s: string): string {
    try {
        if (!s) return '';
        let b = s.replace(/-/g, '+').replace(/_/g, '/');
        const pad = b.length % 4;
        if (pad) b = b + '='.repeat(4 - pad);
        return Buffer.from(b, 'base64').toString('utf8');
    } catch { return ''; }
}

// Trim spaces and trailing slashes for base URLs
function sanitizeBaseUrl(u: string): string {
    return (u || '').trim().replace(/\/+$/, '');
}

function bigrams(s: string): string[] {
    const t = normalizeName(s);
    if (t.length < 2) return [t];
    const grams: string[] = [];
    for (let i = 0; i < t.length - 1; i++) grams.push(t.slice(i, i + 2));
    return grams;
}

function diceSimilarity(a: string, b: string): number {
    const A = bigrams(a), B = bigrams(b);
    if (!A.length && !B.length) return 1;
    if (!A.length || !B.length) return 0;
    const setB = new Map<string, number>();
    for (const g of B) setB.set(g, (setB.get(g) || 0) + 1);
    let inter = 0;
    for (const g of A) {
        const c = setB.get(g) || 0;
        if (c > 0) { inter++; setB.set(g, c - 1); }
    }
    return (2 * inter) / (A.length + B.length);
}

// Levenshtein distance for fuzzy search
function levenshtein(a: string, b: string): number {
    const la = a.length, lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    const dp: number[][] = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;
    for (let i = 1; i <= la; i++) {
        for (let j = 1; j <= lb; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost
            );
        }
    }
    return dp[la][lb];
}

function findBestLogo(countryId: string, baseName: string): string | undefined {
    const exact = logosMap[`${countryId}:${baseName.toLowerCase()}`];
    if (exact) return exact;
    const target = baseName;
    let bestUrl: string | undefined;
    let best = 0;
    const prefix = `${countryId}:`;
    for (const key of Object.keys(logosMap)) {
        if (!key.startsWith(prefix)) continue;
        const name = key.slice(prefix.length);
        const score = diceSimilarity(target, name);
        if (score > best) { best = score; bestUrl = logosMap[key]; }
    }
    return best >= 0.85 ? bestUrl : undefined;
}

function findBestLogoAny(baseName: string): string | undefined {
    const target = baseName;
    let bestUrl: string | undefined;
    let best = 0;
    for (const [key, url] of Object.entries(logosMap)) {
        const name = key.split(':')[1] || '';
        const score = diceSimilarity(target, name);
        if (score > best) { best = score; bestUrl = url; }
    }
    return best >= 0.85 ? bestUrl : undefined;
}

function categoriesOptionsForCountry(countryId: string): string[] {
    // Italy uses categoriesMap (from M3U), others will use static list (loaded later)
    try {
        if (countryId === 'it') {
            const prefix = `${countryId}:`;
            const set = new Set<string>();
            for (const [key, val] of Object.entries(categoriesMap)) {
                if (!key.startsWith(prefix)) continue;
                if (typeof val === 'string' && val.trim()) set.add(val.trim());
            }
            const list = Array.from(set).filter(v => !isBannedCategory(v));
            const sorted = list.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
            return ['Tutti', ...sorted];
        }
        // Non-Italy: build from static list
        const opts = categoriesOptionsFromStatic(countryId);
        if (opts && opts.length) return opts;
    } catch { }
    // For non-Italy we'll compute from static list at request time in manifest handlers
    return ['Tutti'];
}

const HOME_CATALOG_TOKEN = 'hc1';

function buildTvCatalogId(countryId: string, showHomeCatalog = false): string {
    return showHomeCatalog ? `vavoo_tv_home_${countryId}` : `vavoo_tv_${countryId}`;
}

function isTruthyToggle(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function normCatStr(s?: string): string {
    return (s || '').trim().toLowerCase();
}

// Treat these genre values as "show all" (no filtering)
function isAllGenre(s?: string): boolean {
    const v = normCatStr(s);
    // Common variants coming from different UIs/locales
    // 'genre' is sent by Stremio when clicking the default unselected filter option
    return v === '' || v === 'tutti' || v === 'all' || v === 'any' || v === 'none' || v === 'genre';
}

// Categories to always hide from filters and meta genres
const BANNED_CATEGORIES = new Set(['pluto tv italia', 'eventi live']);
function isBannedCategory(s?: string): boolean {
    const v = normCatStr(s);
    if (BANNED_CATEGORIES.has(v)) return true;
    // Ban all "eventi live" variants (SPORTSONLINE, STREAMED, DLHD, etc.)
    if (v.startsWith('eventi live')) return true;
    return false;
}

// Static channels list for non-Italy (logos & categories)
type StaticEntry = { name: string; country: string; logo?: string | null; category?: string | null };
let staticByCountry: Record<string, StaticEntry[]> = {};
// Optional per-URL overrides for Italy (e.g., force names like "ITALIA 1 (1)" from M3U)
const itOverridesByUrl: Record<string, { name: string }> = {};
// Minimal static overrides for known Italia 1 entries (exact names + category)
const IT_STATIC_OVERRIDES: Record<string, { name: string; cat?: string }> = {
    'https://vavoo.to/vavoo-iptv/play/663536394520458805ef6': { name: 'ITALIA 1 (1)', cat: 'Mediaset' },
    'https://vavoo.to/vavoo-iptv/play/633342961994dc5083ad5': { name: 'ITALIA 1 (2)', cat: 'Mediaset' }
};
// Lazy shard path helpers for dist builds
function shardPathCandidates(cid: string): string[] {
    return [
        // Runtime dist path
        path.join(__dirname, 'channels', 'by-country', `${cid}.json`),
        // Fallbacks that may help in dev
        path.resolve(__dirname, '../channels/by-country', `${cid}.json`),
        path.resolve(__dirname, '../src/channels/by-country', `${cid}.json`),
    ];
}

// Cache resolved hints per country and baseName to avoid repeated fuzzy matching
type ResolvedHint = { logo?: string; cat?: string };
const resolvedHints: Record<string, Record<string, ResolvedHint>> = {};
function getResolvedHint(countryId: string, baseName: string): ResolvedHint {
    const key = baseName.toLowerCase();
    let bucket = resolvedHints[countryId];
    if (!bucket) {
        bucket = readHints(countryId);
        resolvedHints[countryId] = bucket;
    }
    if (bucket[key]) return bucket[key];
    let logo: string | undefined;
    let cat: string | undefined;
    if (countryId === 'it') {
        logo = findBestLogo(countryId, baseName);
        cat = findBestCategory(countryId, baseName);
    } else {
        logo = findStaticLogo(countryId, baseName);
        cat = findStaticCategory(countryId, baseName);
    }
    const h = { logo, cat } as ResolvedHint;
    // Italy categories come from the M3U fetched at runtime: don't pin a miss before it has loaded
    if (countryId === 'it' && !cat) return h;
    bucket[key] = h;
    // write-through persist (best-effort)
    try { writeHints(countryId, bucket); } catch { }
    return h;
}
function loadShardForCountry(cid: string): void {
    try {
        if (!cid || cid === 'it') return;
        if (staticByCountry[cid] && staticByCountry[cid].length) return;
        for (const p of shardPathCandidates(cid)) {
            try {
                if (fs.existsSync(p)) {
                    const raw = fs.readFileSync(p, 'utf8');
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr)) {
                        staticByCountry[cid] = arr as StaticEntry[];
                        vdbg('Shard loaded', { cid, path: p, count: (arr as any[]).length });
                        return;
                    }
                }
            } catch { }
        }
    } catch { }
}
function countryNameToId(n: string): string | null {
    const map: Record<string, string> = {
        italy: 'it', italia: 'it', it: 'it',
        france: 'fr', fr: 'fr',
        germany: 'de', de: 'de',
        spain: 'es', es: 'es',
        portugal: 'pt', pt: 'pt',
        netherlands: 'nl', nederland: 'nl', nl: 'nl',
        albania: 'al', al: 'al',
        turkey: 'tr', türkiye: 'tr', tr: 'tr',
        'united kingdom': 'uk', uk: 'uk', england: 'uk', 'great britain': 'uk',
        arabia: 'ar', arabic: 'ar', 'saudi arabia': 'ar',
        balkans: 'bk',
        russia: 'ru', ru: 'ru',
        romania: 'ro', ro: 'ro',
        poland: 'pl', pl: 'pl',
        bulgaria: 'bg', bg: 'bg',
    };
    const key = (n || '').trim().toLowerCase();
    return map[key] || null;
}
function loadStaticChannels() {
    try {
        const candidates = [
            path.join(__dirname, 'channels', 'lists.json'),
            path.resolve(__dirname, '../src/channels/lists.json'),
        ];
        let raw: string | null = null;
        for (const p of candidates) { try { if (fs.existsSync(p)) { raw = fs.readFileSync(p, 'utf8'); break; } } catch { } }
        if (!raw) { staticByCountry = {}; return; }
        const arr = JSON.parse(raw) as StaticEntry[];
        const by: Record<string, StaticEntry[]> = {};
        for (const e of arr) {
            const cid = countryNameToId(e.country);
            if (!cid || cid === 'it') continue;
            (by[cid] ||= []).push(e);
        }
        staticByCountry = by;
        vdbg('Static channels loaded:', Object.keys(staticByCountry));
    } catch { staticByCountry = {}; }
}

// --- Auto-invalidate hints cache if underlying lists.json changed (non-Italy static) ---
try {
    const hashFile = path.join(__dirname, 'lists.hash');
    const stateFile = path.join(__dirname, 'cache', 'lists.hash.last');
    if (fs.existsSync(hashFile)) {
        const currentHash = fs.readFileSync(hashFile, 'utf8').trim();
        let previous = '';
        try { previous = fs.readFileSync(stateFile, 'utf8').trim(); } catch { }
        if (currentHash && previous && currentHash !== previous) {
            // Purge hints cache so new logos/categories from static list are picked up
            const hintsDir = path.join(__dirname, 'cache', 'hints');
            try {
                if (fs.existsSync(hintsDir)) {
                    for (const f of fs.readdirSync(hintsDir)) {
                        try { fs.unlinkSync(path.join(hintsDir, f)); } catch { }
                    }
                    vdbg('Hints cache purged due to lists.json change');
                }
            } catch { }
        }
        if (currentHash && currentHash !== previous) {
            try {
                fs.mkdirSync(path.join(__dirname, 'cache'), { recursive: true });
                fs.writeFileSync(stateFile, currentHash + '\n', 'utf8');
            } catch { }
        }
    }
} catch { }
function findStaticBest(countryId: string, baseName: string): StaticEntry | null {
    if (!staticByCountry[countryId] || !staticByCountry[countryId].length) loadShardForCountry(countryId);
    const list = staticByCountry[countryId] || [];
    if (!list.length) return null;
    let best = 0; let bestIdx = -1;
    for (let i = 0; i < list.length; i++) {
        const score = diceSimilarity(baseName, list[i].name || '');
        if (score > best) { best = score; bestIdx = i; }
    }
    return best >= 0.85 && bestIdx >= 0 ? list[bestIdx] : null;
}
function findStaticLogo(countryId: string, baseName: string): string | undefined {
    const e = findStaticBest(countryId, baseName);
    return (e?.logo || undefined) || undefined;
}
function findStaticCategory(countryId: string, baseName: string): string | undefined {
    const e = findStaticBest(countryId, baseName);
    const cat = (e?.category || undefined) || undefined;
    return cat ? cat : undefined;
}

function categoriesOptionsFromStatic(countryId: string): string[] {
    try {
        if (!staticByCountry[countryId] || !staticByCountry[countryId].length) loadShardForCountry(countryId);
        const arr = staticByCountry[countryId] || [];
        if (!arr.length) return ['Tutti'];
        const set = new Set<string>();
        for (const e of arr) {
            const c = (e?.category || '').toString().trim();
            if (!c) continue;
            if (isBannedCategory(c)) continue;
            set.add(c);
        }
        const list = Array.from(set);
        const sorted = list.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
        return ['Tutti', ...sorted];
    } catch {
        return ['Tutti'];
    }
}

function findBestCategory(countryId: string, baseName: string): string | undefined {
    const exact = categoriesMap[`${countryId}:${baseName.toLowerCase()}`];
    if (exact) return exact;
    const target = baseName;
    let bestCat: string | undefined;
    let best = 0;
    const prefix = `${countryId}:`;
    for (const key of Object.keys(categoriesMap)) {
        if (!key.startsWith(prefix)) continue;
        const name = key.slice(prefix.length);
        const score = diceSimilarity(target, name);
        if (score > best) { best = score; bestCat = categoriesMap[key]; }
    }
    return best >= 0.85 ? bestCat : undefined;
}

function maskSig(s: string): string {
    if (!s) return '';
    if (s.length <= 16) return s.replace(/.(?=.{4}$)/g, '*');
    return `${s.slice(0, 8)}${'*'.repeat(Math.max(0, s.length - 16))}${s.slice(-8)}`;
}

// Toggle to include stream headers: default OFF
function shouldIncludeStreamHeaders(req: any): boolean {
    try {
        // Query override: ?hdr=1 to enable, ?hdr=0 to disable
        const q = (req?.query || {}) as Record<string, any>;
        const qv = typeof q.hdr === 'string' ? q.hdr.toLowerCase() : undefined;
        if (qv === '1' || qv === 'true') return true;
        if (qv === '0' || qv === 'false') return false;
        // Path-based config: /cfg-...-hdr1/... enables headers
        const url = String(req?.originalUrl || req?.url || '');
        const m = url.match(/\/cfg-([^/]+)/i);
        const cfg = m?.[1] || '';
        if (cfg.toLowerCase().split('-').includes('hdr1')) return true;
    } catch { }
    return false; // default OFF
}

// Simple on-disk cache for daily catalogs (persist across restarts while container is alive)
type CatalogCache = { updatedAt: number; countries: Record<string, any[]> };
const CACHE_FILE = path.join(__dirname, 'vavoo_catalog_cache.json');
let currentCache: CatalogCache = { updatedAt: 0, countries: {} };

function readCacheFromDisk(): CatalogCache {
    try {
        const raw = fs.readFileSync(CACHE_FILE, 'utf8');
        const j = JSON.parse(raw);
        if (j && typeof j === 'object' && j.countries) {
            for (const [k, v] of Object.entries(j.countries)) {
                if (!Array.isArray(v) || v.length === 0) {
                    delete (j.countries as any)[k];
                }
            }
            return j as CatalogCache;
        }
    } catch { }
    return { updatedAt: 0, countries: {} };
}

function writeCacheToDisk(cache: CatalogCache) {
    try {
        if (!cache || !cache.countries) return;
        const hasValid = Object.values(cache.countries).some(arr => Array.isArray(arr) && arr.length > 0);
        if (!hasValid) return;
        fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
    } catch (e) { console.error('Cache write error:', e); }
}

// On-demand per-country disk cache (keeps memory small and avoids loading all countries)
const CAT_CACHE_DIR = path.join(__dirname, 'cache', 'catalog');
type CountryCatalogFile = { updatedAt: number; items: any[] };
function ensureDir(p: string) {
    try { fs.mkdirSync(p, { recursive: true }); } catch { }
}
function readCountryCatalogFromDisk(cid: string): CountryCatalogFile | null {
    try {
        const file = path.join(CAT_CACHE_DIR, `${cid}.json`);
        if (!fs.existsSync(file)) return null;
        const raw = fs.readFileSync(file, 'utf8');
        const j = JSON.parse(raw);
        if (j && typeof j === 'object' && Array.isArray(j.items) && j.items.length > 0) return j as CountryCatalogFile;
    } catch { }
    return null;
}
function writeCountryCatalogToDisk(cid: string, data: CountryCatalogFile) {
    try {
        if (!data || !Array.isArray(data.items) || data.items.length === 0) return;
        ensureDir(CAT_CACHE_DIR);
        const file = path.join(CAT_CACHE_DIR, `${cid}.json`);
        fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) { console.error('Country cache write error:', cid, e); }
}

// Persisted resolved hints (logos/categories) per country
const HINTS_DIR = path.join(__dirname, 'cache', 'hints');
function readHints(cid: string): Record<string, ResolvedHint> {
    try {
        const f = path.join(HINTS_DIR, `${cid}.json`);
        if (!fs.existsSync(f)) return {};
        const raw = fs.readFileSync(f, 'utf8');
        const j = JSON.parse(raw);
        if (j && typeof j === 'object') return j as Record<string, ResolvedHint>;
    } catch { }
    return {};
}
function writeHints(cid: string, data: Record<string, ResolvedHint>) {
    try { ensureDir(HINTS_DIR); fs.writeFileSync(path.join(HINTS_DIR, `${cid}.json`), JSON.stringify(data), 'utf8'); } catch { }
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000; // reserved (no TTL enforced for disk cache now)
let lastM3UUpdate = 0;
// Deduplicate concurrent fetches for the same country
const inflightCatalogFetch: Record<string, Promise<any[]>> = {};
// Global concurrency guard to avoid spikes if many different countries are requested at once
const MAX_CATALOG_FETCHES = Math.max(1, Number(process.env.VAVOO_MAX_FETCH || 3) || 3);
let activeCatalogFetches = 0;
const fetchWaiters: Array<() => void> = [];
async function withCatalogFetchSlot<T>(fn: () => Promise<T>): Promise<T> {
    if (activeCatalogFetches >= MAX_CATALOG_FETCHES) {
        await new Promise<void>(resolve => fetchWaiters.push(resolve));
    }
    activeCatalogFetches++;
    try {
        return await fn();
    } finally {
        activeCatalogFetches--;
        const next = fetchWaiters.shift();
        if (next) { try { next(); } catch { } }
    }
}
// Same Vavoo backend is served by several frontends; tried in order.
const LIVE2_BASES = ['https://vavoo.to', 'https://voltop.net', 'https://vavoo.net'];
const RESOLVE_BASES = ['https://voltop.net', 'https://vavoo.net', 'https://kool.to', 'https://kool.ws', 'https://vavoo.to'];
const V2_BASES = ['https://voltop.net', 'https://vavoo.net', 'https://kool.to', 'https://kool.ws', 'https://geil.to'];
// Unsigned v2 API: GET /live/resolve?url=<base>/live/play/<play3 id>
async function resolveVavooV2(play3Url: string): Promise<string | null> {
    const id = play3Url.match(/\/live2\/play3\/(\d+)/)?.[1];
    if (!id) return null;
    for (const base of V2_BASES) {
        try {
            const r = await fetch(`${base}/live/resolve?url=${encodeURIComponent(`${base}/live/play/${id}`)}`, { headers: { 'User-Agent': 'MediaHubMX/2' }, timeout: 5000 } as any);
            if (!r.ok) continue;
            const j: any = await r.json();
            if (j && typeof j.url === 'string' && j.url.startsWith('http')) return j.url;
        } catch { }
    }
    return null;
}

// Public Vavoo index: each entry has a direct play3 HLS link (no signature needed).
let live2Cache: { at: number; items: any[] } | null = null;
let live2Inflight: Promise<any[]> | null = null;
async function getLive2Index(): Promise<any[]> {
    if (live2Cache && Date.now() - live2Cache.at < 60 * 60 * 1000) return live2Cache.items;
    if (live2Inflight) return live2Inflight;
    live2Inflight = (async () => {
        for (const base of LIVE2_BASES) {
            try {
                const r = await fetch(`${base}/live2/index?output=json`, { headers: { 'User-Agent': 'VAVOO/2.6' }, timeout: 15000 } as any);
                const j: any = await r.json();
                if (Array.isArray(j) && j.length) { live2Cache = { at: Date.now(), items: j }; break; }
            } catch { }
        }
        return live2Cache?.items || [];
    })();
    try { return await live2Inflight; } finally { live2Inflight = null; }
}
async function play3UrlsFor(cid: string, baseName: string): Promise<string[]> {
    const c = SUPPORTED_COUNTRIES.find(x => x.id === cid);
    if (!c) return [];
    const groups = [c.group, ...(c.id === 'nl' ? ['Netherlands', 'Holland'] : [])];
    const key = cleanupChannelName(baseName).toUpperCase();
    const out: string[] = [];
    for (const it of await getLive2Index()) {
        const url = String(it?.url || '');
        if (!/\/live2\/play3\//.test(url) || !groups.includes(String(it?.group || ''))) continue;
        if (cleanupChannelName(String(it?.name || '')).toUpperCase() === key && !out.includes(url)) out.push(url);
    }
    return out;
}

async function getOrFetchCountryCatalog(cid: string): Promise<any[]> {
    try {
        // 1) In-memory
        const mem = currentCache.countries[cid];
        if (mem && Array.isArray(mem) && mem.length > 0) return mem;
        // 2) Disk cache (permanent until restart; no TTL)
        const disk = readCountryCatalogFromDisk(cid);
        if (disk && Array.isArray(disk.items) && disk.items.length > 0) {
            currentCache.countries[cid] = disk.items;
            return disk.items;
        }
        // 2.5) If a fetch is already in-flight, await it
        if (Object.prototype.hasOwnProperty.call(inflightCatalogFetch, cid)) {
            try { return await inflightCatalogFetch[cid]; } catch { /* fall-through */ }
        }
        // 3) Fetch on demand
        const c = SUPPORTED_COUNTRIES.find(x => x.id === cid);
        if (!c) return [];
        let sig = await getVavooSignature(null);
        if (!sig) return [];
        vdbg('CATALOG FETCH start', { cid });
        inflightCatalogFetch[cid] = withCatalogFetchSlot(async () => {
            const groupCandidates = [c.group, ...(c.id === 'nl' ? ['Netherlands', 'Holland'] : [])];
            let items: any[] = [];
            for (const g of groupCandidates) {
                try {
                    const res = await vavooCatalog(g, sig);
                    if (res && res.length) { items = res; break; }
                } catch { }
            }
            if (!items || !items.length) {
                try {
                    const freshSig = await getVavooSignature(null);
                    if (freshSig) {
                        sig = freshSig;
                        const res = await vavooCatalog(c.group, freshSig);
                        if (res && res.length) items = res;
                    }
                } catch { }
            }
            if (!items || !items.length) {
                vdbg('CATALOG FETCH empty or failed', { cid });
                if (currentCache.countries[cid]?.length) return currentCache.countries[cid];
                // Catalog down: rebuild from live2; padded ids resolve like regular vavoo-iptv/play links
                const groups = [c.group, ...(c.id === 'nl' ? ['Netherlands', 'Holland'] : [])];
                const fb = (await getLive2Index())
                    .filter((it: any) => groups.includes(String(it?.group || '')))
                    .map((it: any) => {
                        const m = String(it?.url || '').match(/\/live2\/play3\/(\d+)/);
                        return m ? { name: String(it?.name || 'Unknown'), url: `https://vavoo.to/vavoo-iptv/play/${m[1]}000000000000` } : null;
                    })
                    .filter(Boolean);
                if (!fb.length) return [];
                console.log(`[CATALOG] ${cid}: catalog down, using live2 index (${fb.length} items)`);
                items = fb;
            }
            const slim = items.map((it: any) => ({
                name: cleanupChannelName(String(it?.name || 'Unknown')),
                url: String((it && (it.url || it.play || it.href || it.link)) || ''),
                poster: it?.poster || it?.image || undefined,
                description: undefined,
            }));
            const existingCount = currentCache.countries[cid]?.length || 0;
            const isTruncated = cid === 'it' && slim.length < 350 && existingCount >= 350;
            if (slim.length > 0 && !isTruncated) {
                currentCache.countries[cid] = slim;
                writeCountryCatalogToDisk(cid, { updatedAt: Date.now(), items: slim });
                if ((globalThis as any).__vavooMetasCache) {
                    delete (globalThis as any).__vavooMetasCache[cid];
                }
            } else if (isTruncated) {
                console.warn(`[CATALOG] Preserving existing Italy cache (${existingCount} items) instead of truncated fetch (${slim.length} items)`);
                return currentCache.countries[cid] || [];
            }
            // Italy: refresh logos/categories from M3U occasionally
            if (cid === 'it' && slim.length > 0 && Date.now() - lastM3UUpdate > 6 * 60 * 60 * 1000) {
                try { await updateLogosFromM3U(); } catch { }
            }
            vdbg('CATALOG FETCH done', { cid, count: slim.length });
            return slim;
        });
        try {
            return await inflightCatalogFetch[cid];
        } finally {
            delete inflightCatalogFetch[cid];
        }
    } catch {
        return [];
    }
}

function getClientIpFromReq(req: any): string | null {
    try {
        const headers = (req?.headers || {}) as Record<string, string | string[]>;
        const asStr = (v?: string | string[]) => Array.isArray(v) ? v[0] : (v || '');
        const normalize = (raw: string) => {
            if (!raw) return '';
            let ip = raw.trim();
            // Remove surrounding brackets for IPv6 [::1]
            if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
            // Strip port (both IPv4:port and [IPv6]:port and IPv6:port without brackets)
            if (/^\[.*\]:\d+$/.test(raw)) {
                ip = raw.replace(/^\[(.*)\]:\d+$/, '$1');
            } else if (/^.*:\d+$/.test(raw) && ip.indexOf(':') === ip.lastIndexOf(':')) {
                // Only one colon -> IPv4:port
                ip = ip.replace(/:(\d+)$/, '');
            }
            // IPv4-mapped IPv6 ::ffff:1.2.3.4
            const mapped = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)/i);
            if (mapped) ip = mapped[1];
            return ip;
        };
        const isPrivateV4 = (ip: string) => {
            const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
            if (!m) return false;
            const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
            if (a === 10 || a === 127) return true;
            if (a === 172 && b >= 16 && b <= 31) return true;
            if (a === 192 && b === 168) return true;
            if (a === 169 && b === 254) return true;
            return false;
        };
        const isPrivate = (ip: string) => {
            if (!ip) return true;
            if (ip.includes('.')) return isPrivateV4(ip);
            // IPv6 private ranges: ::1/128, fc00::/7 (unique local), fe80::/10 (link-local)
            const low = ip.toLowerCase();
            if (low === '::1') return true;
            if (low.startsWith('fc') || low.startsWith('fd')) return true; // fc00::/7
            if (low.startsWith('fe80:')) return true; // link-local
            return false;
        };
        const pickFirstPublic = (candidates: string[]): string | null => {
            for (const raw of candidates) {
                const ip = normalize(raw);
                if (ip && !isPrivate(ip)) return ip;
            }
            // fallback to first non-empty normalized
            for (const raw of candidates) {
                const ip = normalize(raw);
                if (ip) return ip;
            }
            return null;
        };

        // 1) Proxy headers (prefer original client)
        const xff = asStr(headers['x-forwarded-for']);
        if (xff) {
            const list = xff.split(',').map(s => s.trim()).filter(Boolean);
            const got = pickFirstPublic(list);
            if (got) return got;
        }
        const directHeaders = [
            'cf-connecting-ip',
            'true-client-ip',
            'x-real-ip',
            'x-client-ip',
            'fly-client-ip',
            'fastly-client-ip',
            'x-forwarded',
            'forwarded'
        ];
        for (const h of directHeaders) {
            const val = asStr((headers as any)[h]);
            if (val) {
                const ip = normalize(val);
                if (ip) return ip;
            }
        }

        // 2) Express-provided ip when trust proxy is enabled
        const expIp = normalize(String((req as any)?.ip || ''));
        if (expIp) return expIp;

        // 3) Socket addresses
        const ra = normalize(String((req?.socket as any)?.remoteAddress || (req?.connection as any)?.remoteAddress || ''));
        if (ra) return ra;

        return null;
    } catch {
        return null;
    }
}

async function getVavooSignature(clientIp: string | null) {
    const uniqueId = crypto.randomBytes(8).toString('hex');
    const nowMs = Date.now();
    const body: any = {
        token: '',
        reason: 'app-focus',
        locale: 'de',
        theme: 'dark',
        metadata: {
            device: { type: 'phone', uniqueId },
            os: { name: 'android', version: '14', abis: ['arm64-v8a'], host: 'android' },
            app: { platform: 'android' },
            version: { package: 'net.vypn.app', binary: '1.4.1', js: '1.4.1' }
        },
        appFocusTime: 0,
        playerActive: false,
        playDuration: 0,
        devMode: false,
        hasAddon: true,
        castConnected: false,
        package: 'net.vypn.app',
        version: '1.4.1',
        process: 'app',
        firstAppStart: nowMs - 86400000,
        lastAppStart: nowMs,
        ipLocation: clientIp || null,
        adblockEnabled: true,
        migrationApplied: false,
        migrationTargetInstalled: false,
        proxy: { supported: ['ss'], engine: 'Mu', ssVersion: '2022', enabled: false, autoServer: true, id: '' },
        iap: { supported: false, error: '' }
    };
    const headers: any = {
        'user-agent': VAVOO_PING_UA,
        'accept': 'application/json',
        'content-type': 'application/json; charset=utf-8',
        'accept-encoding': 'gzip',
        'Accept-Language': 'de'
    };
    vdbg('PING ipLocation', clientIp);
    const res = await fetch('https://www.vypn.net/api/app/ping', { method: 'POST', headers, body: JSON.stringify(body), agent: getAgent('https://www.vypn.net/api/app/ping'), timeout: 8000 } as any);
    if (!res.ok) return null;
    const json: any = await res.json();
    return json?.addonSig || null;
}

async function getTsSignature(): Promise<string | null> {
    const vec = '9frjpxPjxSNilxJPCJ0XGYs6scej3dW/h/VWlnKUiLSG8IP7mfyDU7NirOlld+VtCKGj03XjetfliDMhIev7wcARo+YTU8KPFuVQP9E2DVXzY2BFo1NhE6qEmPfNDnm74eyl/7iFJ0EETm6XbYyz8IKBkAqPN/Spp3PZ2ulKg3QBSDxcVN4R5zRn7OsgLJ2CNTuWkd/h451lDCp+TtTuvnAEhcQckdsydFhTZCK5IiWrrTIC/d4qDXEd+GtOP4hPdoIuCaNzYfX3lLCwFENC6RZoTBYLrcKVVgbqyQZ7DnLqfLqvf3z0FVUWx9H21liGFpByzdnoxyFkue3NzrFtkRL37xkx9ITucepSYKzUVEfyBh+/3mtzKY26VIRkJFkpf8KVcCRNrTRQn47Wuq4gC7sSwT7eHCAydKSACcUMMdpPSvbvfOmIqeBNA83osX8FPFYUMZsjvYNEE3arbFiGsQlggBKgg1V3oN+5ni3Vjc5InHg/xv476LHDFnNdAJx448ph3DoAiJjr2g4ZTNynfSxdzA68qSuJY8UjyzgDjG0RIMv2h7DlQNjkAXv4k1BrPpfOiOqH67yIarNmkPIwrIV+W9TTV/yRyE1LEgOr4DK8uW2AUtHOPA2gn6P5sgFyi68w55MZBPepddfYTQ+E1N6R/hWnMYPt/i0xSUeMPekX47iucfpFBEv9Uh9zdGiEB+0P3LVMP+q+pbBU4o1NkKyY1V8wH1Wilr0a+q87kEnQ1LWYMMBhaP9yFseGSbYwdeLsX9uR1uPaN+u4woO2g8sw9Y5ze5XMgOVpFCZaut02I5k0U4WPyN5adQjG8sAzxsI3KsV04DEVymj224iqg2Lzz53Xz9yEy+7/85ILQpJ6llCyqpHLFyHq/kJxYPhDUF755WaHJEaFRPxUqbparNX+mCE9Xzy7Q/KTgAPiRS41FHXXv+7XSPp4cy9jli0BVnYf13Xsp28OGs/D8Nl3NgEn3/eUcMN80JRdsOrV62fnBVMBNf36+LbISdvsFAFr0xyuPGmlIETcFyxJkrGZnhHAxwzsvZ+Uwf8lffBfZFPRrNv+tgeeLpatVcHLHZGeTgWWml6tIHwWUqv2TVJeMkAEL5PPS4Gtbscau5HM+FEjtGS+KClfX1CNKvgYJl7mLDEf5ZYQv5kHaoQ6RcPaR6vUNn02zpq5/X3EPIgUKF0r/0ctmoT84B2J1BKfCbctdFY9br7JSJ6DvUxyde68jB+Il6qNcQwTFj4cNErk4x719Y42NoAnnQYC2/qfL/gAhJl8TKMvBt3Bno+va8ve8E0z8yEuMLUqe8OXLce6nCa+L5LYK1aBdb60BYbMeWk1qmG6Nk9OnYLhzDyrd9iHDd7X95OM6X5wiMVZRn5ebw4askTTc50xmrg4eic2U1w1JpSEjdH/u/hXrWKSMWAxaj34uQnMuWxPZEXoVxzGyuUbroXRfkhzpqmqqqOcypjsWPdq5BOUGL/Riwjm6yMI0x9kbO8+VoQ6RYfjAbxNriZ1cQ+AW1fqEgnRWXmjt4Z1M0ygUBi8w71bDML1YG6UHeC2cJ2CCCxSrfycKQhpSdI1QIuwd2eyIpd4LgwrMiY3xNWreAF+qobNxvE7ypKTISNrz0iYIhU0aKNlcGwYd0FXIRfKVBzSBe4MRK2pGLDNO6ytoHxvJweZ8h1XG8RWc4aB5gTnB7Tjiqym4b64lRdj1DPHJnzD4aqRixpXhzYzWVDN2kONCR5i2quYbnVFN4sSfLiKeOwKX4JdmzpYixNZXjLkG14seS6KR0Wl8Itp5IMIWFpnNokjRH76RYRZAcx0jP0V5/GfNNTi5QsEU98en0SiXHQGXnROiHpRUDXTl8FmJORjwXc0AjrEMuQ2FDJDmAIlKUSLhjbIiKw3iaqp5TVyXuz0ZMYBhnqhcwqULqtFSuIKpaW8FgF8QJfP2frADf4kKZG1bQ99MrRrb2A=';
    try {
        const res = await fetch('https://www.vavoo.tv/api/box/ping2', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: `vec=${encodeURIComponent(vec)}`,
            timeout: 8000
        } as any);
        if (!res.ok) return null;
        const j: any = await res.json();
        return j?.response?.signed || null;
    } catch {
        return null;
    }
}

function buildTsFallbackUrl(vavooPlayUrl: string, tsSig: string): string | null {
    if (!vavooPlayUrl || !tsSig) return null;
    if (!/vavoo-iptv/i.test(vavooPlayUrl)) return null;
    const base = vavooPlayUrl
        .replace(/vavoo-iptv/ig, 'live2')
        .replace(/\/index\.m3u8(?:\?.*)?$/i, '')
        .replace(/\/+$/, '');
    if (!base) return null;
    return `${base}.ts?n=1&b=5&vavoo_auth=${encodeURIComponent(tsSig)}`;
}

async function vavooCatalog(group: string, signature: string): Promise<any[] | null> {
    const headers: any = {
        'user-agent': VAVOO_API_UA,
        'accept': 'application/json',
        'content-type': 'application/json; charset=utf-8',
        'accept-encoding': 'gzip',
        'mediahubmx-signature': signature
    };
    const out: any[] = [];
    let cursor: any = 0;
    let page = 0;
    do {
        page++;
        if (page > 1) {
            await sleep(300); // polite pause between pages
        }
        const body = { language: 'de', region: 'AT', catalogId: 'iptv', id: 'iptv', adult: false, search: '', sort: 'name', filter: { group }, cursor, clientVersion: '3.1.0' };
        let success = false;
        let lastErr = '';
        for (let attempt = 0; attempt < 3; attempt++) {
            if (attempt > 0) {
                console.warn(`[CATALOG] Retrying page ${page} for group ${group} (cursor: ${cursor}) in 2s (attempt ${attempt + 1}/3)...`);
                await sleep(2000);
            }
            try {
                const res = await fetch('https://vavoo.to/mediahubmx-catalog.json', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body),
                    agent: getAgent('https://vavoo.to/mediahubmx-catalog.json'),
                    timeout: 12000
                } as any);
                if (!res.ok) {
                    lastErr = `HTTP ${res.status}`;
                    console.warn(`[CATALOG] vavooCatalog response not ok for group ${group} (page ${page}, attempt ${attempt + 1}): ${lastErr}`);
                    continue;
                }
                const j: any = await res.json();
                out.push(...(j?.items || []));
                cursor = j?.nextCursor;
                success = true;
                break;
            } catch (fetchErr: any) {
                lastErr = fetchErr?.message || String(fetchErr);
                console.warn(`[CATALOG] vavooCatalog fetch error for group ${group} (page ${page}, attempt ${attempt + 1}):`, lastErr);
            }
        }
        if (!success) {
            console.error(`[CATALOG] vavooCatalog failed to fetch page ${page} for group ${group} after retries: ${lastErr}`);
            // Incomplete pagination: return null so callers preserve the existing complete cache
            return null;
        }
    } while (cursor);
    return out;
}

async function resolveVavooPlay(url: string, signature: string): Promise<string | null> {
    const headers: any = {
        'user-agent': VAVOO_RESOLVE_UA,
        'accept': 'application/json',
        'content-type': 'application/json; charset=utf-8',
        'accept-encoding': 'gzip',
        'mediahubmx-signature': signature
    };
    const body = JSON.stringify({ language: 'de', region: 'AT', url, clientVersion: '3.1.0' });
    for (const base of RESOLVE_BASES) {
        try {
            const endpoint = `${base}/mediahubmx-resolve.json`;
            const res = await fetch(endpoint, {
                method: 'POST',
                headers,
                body,
                agent: getAgent(endpoint),
                timeout: 8000
            } as any);
            if (!res.ok) continue;
            const j: any = await res.json();
            if (Array.isArray(j) && j[0]?.url) return String(j[0].url);
            if (j?.url) return String(j.url);
            if (j?.data?.url) return String(j.data.url);
        } catch { }
    }
    return null;
}

// Combined resolve with plugin-aligned auth headers, IP rewriting, and TS fallback.
async function resolveVavooCleanUrl(vavooPlayUrl: string, clientIp: string | null): Promise<{ url: string; headers: Record<string, string>; validUntil?: number } | null> {
    try {
        if (!vavooPlayUrl || !vavooPlayUrl.includes('vavoo.to')) return null;

        const startedAt = Date.now();
        let sigValidUntil = 0;
        vdbg('Clean resolve START', { url: vavooPlayUrl.substring(0, 120), ip: clientIp || '(none)' });

        // Prepare ping payload with client IP in ipLocation
        const uniqueId = crypto.randomBytes(8).toString('hex');
        const nowMs = Date.now();
        const pingBody: any = {
            token: '',
            reason: 'app-focus',
            locale: 'de',
            theme: 'dark',
            metadata: {
                device: { type: 'phone', uniqueId },
                os: { name: 'android', version: '14', abis: ['arm64-v8a'], host: 'android' },
                app: { platform: 'android' },
                version: { package: 'net.vypn.app', binary: '1.4.1', js: '1.4.1' }
            },
            appFocusTime: 0,
            playerActive: false,
            playDuration: 0,
            devMode: false,
            hasAddon: true,
            castConnected: false,
            package: 'net.vypn.app',
            version: '1.4.1',
            process: 'app',
            firstAppStart: nowMs - 86400000,
            lastAppStart: nowMs,
            ipLocation: clientIp || null,
            adblockEnabled: true,
            migrationApplied: false,
            migrationTargetInstalled: false,
            proxy: { supported: ['ss'], engine: 'Mu', ssVersion: '2022', enabled: false, autoServer: true, id: '' },
            iap: { supported: false, error: '' }
        };
        const pingHeaders: Record<string, string> = {
            'user-agent': VAVOO_PING_UA,
            'accept': 'application/json',
            'content-type': 'application/json; charset=utf-8',
            'accept-encoding': 'gzip',
            'Accept-Language': 'de'
        };
        // Forward client IP in transport headers
        if (clientIp) {
            pingHeaders['x-forwarded-for'] = clientIp;
            pingHeaders['x-real-ip'] = clientIp;
            vdbg('Ping will forward client IP', { xff: clientIp, ipLocation: pingBody.ipLocation });
        } else {
            vdbg('Ping will use SERVER IP (no client IP observed)');
        }

        vdbg('Ping POST https://www.vypn.net/api/app/ping', { ipLocation: pingBody.ipLocation });
        const pingRes = await fetch('https://www.vypn.net/api/app/ping', {
            method: 'POST',
            headers: pingHeaders,
            body: JSON.stringify(pingBody),
            agent: getAgent('https://www.vypn.net/api/app/ping'),
            timeout: 10000
        } as any);
        vdbg('Ping response', { status: (pingRes as any).status, ok: (pingRes as any).ok, tookMs: Date.now() - startedAt });

        let addonSig: string | null = null;
        if (!pingRes.ok) {
            let text = '';
            try { text = await pingRes.text(); } catch { }
            vdbg('Ping NOT OK, body snippet:', text.substring(0, 300));
            // Fallback: retry without forwarding headers and with null ipLocation
            const fallbackBody = { ...pingBody, ipLocation: null };
            const fallbackHeaders: Record<string, string> = {
                'user-agent': VAVOO_PING_UA,
                'accept': 'application/json',
                'content-type': 'application/json; charset=utf-8',
                'accept-encoding': 'gzip',
                'Accept-Language': 'de'
            };
            vdbg('Ping FALLBACK without client headers/ipLocation');
            const pingRes2 = await fetch('https://www.vypn.net/api/app/ping', {
                method: 'POST',
                headers: fallbackHeaders,
                body: JSON.stringify(fallbackBody),
                agent: getAgent('https://www.vypn.net/api/app/ping'),
                timeout: 10000
            } as any);
            vdbg('Ping fallback response', { status: (pingRes2 as any).status, ok: (pingRes2 as any).ok });
            if (!pingRes2.ok) return null;
            const pj2: any = await pingRes2.json();
            addonSig = pj2?.addonSig || null;
            if (!addonSig) return null;
        } else {
            const pingJson: any = await pingRes.json();
            addonSig = pingJson?.addonSig || null;
            if (!addonSig) {
                vdbg('Ping OK but addonSig missing.');
                return null;
            }
        }

        const sigPreview = VAVOO_LOG_SIG_FULL ? String(addonSig) : maskSig(String(addonSig));
        vdbg('Ping OK, addonSig preview:', sigPreview);

        // Decode and REWRITE addonSig: replace ips with client IP, then re-encode
        try {
            const decoded = Buffer.from(String(addonSig), 'base64').toString('utf8');
            vdbg('addonSig base64 decoded (truncated):', decoded.substring(0, 500));
            let sigObj: any = null;
            try { sigObj = JSON.parse(decoded); } catch { }
            if (sigObj) {
                let dataObj: any = {};
                try { dataObj = JSON.parse(sigObj?.data || '{}'); } catch { }
                if (typeof dataObj?.validUntil === 'number') sigValidUntil = dataObj.validUntil;
                const currentIps = Array.isArray(dataObj.ips) ? dataObj.ips : [];
                vdbg('addonSig.data ips (before):', currentIps);
                if (clientIp) {
                    const newIps = [clientIp, ...currentIps.filter((x: any) => x && x !== clientIp)];
                    dataObj.ips = newIps;
                    if (typeof dataObj.ip === 'string') dataObj.ip = clientIp;
                    sigObj.data = JSON.stringify(dataObj);
                    const reencoded = Buffer.from(JSON.stringify(sigObj), 'utf8').toString('base64');
                    vdbg('addonSig REWRITTEN with client IP', { oldLen: String(addonSig).length, newLen: reencoded.length });
                    vdbg('addonSig.data ips (after):', newIps);
                    addonSig = reencoded;
                } else {
                    vdbg('No client IP observed, addonSig not rewritten');
                }
            }
        } catch { }

        // Resolve
        const resolveHeaders: Record<string, string> = {
            'user-agent': VAVOO_RESOLVE_UA,
            'accept': 'application/json',
            'content-type': 'application/json; charset=utf-8',
            'accept-encoding': 'gzip',
            'mediahubmx-signature': addonSig as string
        };
        if (clientIp) {
            resolveHeaders['x-forwarded-for'] = clientIp;
            resolveHeaders['x-real-ip'] = clientIp;
            vdbg('Resolve will forward client IP', { xff: clientIp });
        } else {
            vdbg('Resolve will use SERVER IP (no client IP observed)');
        }
        vdbg('Resolve using signature:', VAVOO_LOG_SIG_FULL ? String(addonSig) : maskSig(String(addonSig)));
        const resolveBody = JSON.stringify({ language: 'de', region: 'AT', url: vavooPlayUrl, clientVersion: '3.1.0' });
        for (const base of RESOLVE_BASES) {
            const endpoint = `${base}/mediahubmx-resolve.json`;
            try {
                const resolveRes = await fetch(endpoint, {
                    method: 'POST',
                    headers: resolveHeaders,
                    body: resolveBody,
                    agent: getAgent(endpoint),
                    timeout: 10000
                } as any);
                vdbg('Resolve response', { base, status: (resolveRes as any).status, ok: (resolveRes as any).ok, tookMs: Date.now() - startedAt });
                if (resolveRes.ok) {
                    const resolveJson: any = await resolveRes.json();
                    let resolved: string | null = null;
                    if (Array.isArray(resolveJson) && resolveJson.length && resolveJson[0]?.url) resolved = String(resolveJson[0].url);
                    else if (resolveJson?.data?.url) resolved = String(resolveJson.data.url);
                    else if (resolveJson?.url) resolved = String(resolveJson.url);
                    if (resolved) {
                        vdbg('Clean resolve SUCCESS', { url: resolved.substring(0, 200), base });
                        return { url: resolved, headers: { 'User-Agent': DEFAULT_VAVOO_UA, 'Referer': 'https://vavoo.to/' }, validUntil: sigValidUntil || (Date.now() + 20 * 60 * 1000) };
                    }
                    vdbg('Resolve OK but no url field in JSON.', { base });
                } else {
                    let text = '';
                    try { text = await resolveRes.text(); } catch { }
                    vdbg('Resolve NOT OK, body snippet:', { base, snippet: text.substring(0, 300) });
                }
            } catch (err: any) {
                vdbg('Resolve exception on mirror', { base, error: err?.message || err });
            }
        }

        // --- Cloudflare Worker Fallback (Multi-worker LB) ---
        if (VAVOO_WORKER_URLS.length > 0) {
            try {
                const selectedWorker = VAVOO_WORKER_URLS[Math.floor(Math.random() * VAVOO_WORKER_URLS.length)];
                vdbg('Direct resolve failed, trying Cloudflare Worker fallback...', { worker: selectedWorker, url: (vavooPlayUrl || '').substring(0, 80) });
                const workerReqUrl = `${selectedWorker.replace(/\/$/, '')}/manifest.m3u8?url=${encodeURIComponent(vavooPlayUrl)}`;
                const workerHeaders: Record<string, string> = {};
                if (clientIp) workerHeaders['X-Forwarded-For'] = clientIp;

                const workerRes = await fetch(workerReqUrl, {
                    method: 'GET',
                    headers: workerHeaders,
                    redirect: 'manual'
                } as any);

                let resolvedUrl: string | null = null;
                if (workerRes.status === 302 || workerRes.status === 301) {
                    resolvedUrl = workerRes.headers.get('Location');
                } else if (workerRes.ok) {
                    const j: any = await workerRes.json().catch(() => ({}));
                    resolvedUrl = j.url || null;
                }

                if (resolvedUrl) {
                    vdbg('Worker fallback SUCCESS', { resolved: resolvedUrl.substring(0, 100), worker: selectedWorker });
                    return { url: resolvedUrl, headers: { 'User-Agent': DEFAULT_VAVOO_UA, 'Referer': 'https://vavoo.to/' } };
                }
                vdbg('Worker fallback failed to return URL', { status: workerRes.status, worker: selectedWorker });
            } catch (e) {
                vdbg('Worker fallback EXCEPTION', (e as any)?.message);
            }
        }

        // Fallback path: convert play URL to live2 ts + vavoo_auth
        const tsSig = await getTsSignature();
        if (!tsSig) return null;
        const tsUrl = buildTsFallbackUrl(vavooPlayUrl, tsSig);
        if (!tsUrl) return null;
        try {
            const probe = await fetch(tsUrl, { method: 'GET', headers: { 'User-Agent': VAVOO_TS_UA }, timeout: 10000 } as any);
            if (!probe.ok) return null;
        } catch {
            return null;
        }
        return { url: tsUrl, headers: { 'User-Agent': VAVOO_TS_UA } };
    } catch (e) {
        const msg = (e as any)?.message || String(e);
        vdbg('Clean resolve ERROR:', msg);
        console.error('[VAVOO] Clean resolve failed:', msg);
        return null;
    }
}

const manifest: Manifest = {
    id: 'org.stremio.vavoo.clean',
    version: '5.1.0',
    name: 'TvVoo',
    description: "Stremio addon that lists VAVOO TV channels and resolves clean HLS using the viewer's IP.",
    background: 'https://raw.githubusercontent.com/qwertyuiop8899/StreamViX/refs/heads/main/public/backround.png',
    logo: 'https://i.imgur.com/miRBJ2B.png',
    types: ['tv'],
    // Explicitly include both 'vavoo' and 'vavoo_' so clients that match prefixes strictly will route streams here
    idPrefixes: ['vavoo', 'vavoo_'],
    catalogs: [
        // TV catalogs for Discovery (with genres)
        ...SUPPORTED_COUNTRIES.map(c => ({
            id: buildTvCatalogId(c.id),
            type: 'tv' as const,
            name: `TvVoo • ${c.name}`,
            extra: [
                ...(epgOn(c.id) ? [{ name: 'date', isRequired: false }] : []),
                { name: 'skip', isRequired: false }
            ]
        })),
        // TV Search catalogs (search only, not shown in Discovery)
        ...SUPPORTED_COUNTRIES.map(c => ({
            id: `vavoo_search_${c.id}`,
            type: 'tv' as const,
            name: `🔎 ${c.name}`,
            extra: [{ name: 'search', isRequired: true }]
        }))
    ],
    resources: ['catalog', 'meta', 'stream'],
    behaviorHints: { configurable: true, configurationRequired: false, epgProvider: true } as any,
    stremioAddonsConfig: {
        issuer: "https://stremio-addons.net",
        signature: "eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4Q0JDLUhTMjU2In0..AEkVpgWVbgdJjE3cp31T4Q.CPmNnZ_2DJV3-gvqMSQf3p23an-90tk1gFl9nd0GEgw27DAn6gBnKPMQsSn0bJwOC4xuGpGpswN5FqTaae6rPs1WQGbvAMINuihb2WTvMpBw3rE1Plt8S_rRvsW1FBWO.QTNtrqn1tT7IiJcZ-kO6PA"
    }
};

const builder = new addonBuilder(manifest);
// Initialize EPG service (can be disabled to reduce memory)
let epg: any;
if (VAVOO_DISABLE_EPG) {
    vdbg('EPG disabled via env');
    epg = { refresh: async () => { }, getIndex: () => ({ updatedAt: 0, byChannel: {}, nameToIds: {}, nowNext: {} }) };
} else {
    const epgUrls = (process.env.EPG_URL || 'https://raw.githubusercontent.com/qwertyuiop8899/TV/refs/heads/main/epg.xml').split(',').map((u: string) => u.trim()).filter(Boolean);
    const epgTz = process.env.EPG_FALLBACK_TZ || 'Europe/Rome';
    epg = new EPGService({
        url: epgUrls,
        refreshCron: '0 */10 * * *',
        fallbackTimeZone: epgTz,
        // Only apply the fallback TZ to Italian-looking ids when no override is set
        fallbackTimeZoneFilter: process.env.EPG_FALLBACK_TZ ? undefined : (chId: string) => /(^|\.)it(\.|$)/i.test(chId) || /italy|italia/i.test(chId),
    });
    // Kick off initial fetch in background (don’t block server startup)
    epg.refresh().catch(() => { });
}

// Catalog handler: list Vavoo channels for the selected country
builder.defineCatalogHandler(async ({ id, type, extra }: { id: string; type: string; extra?: any }) => {
    try {
        console.log('[CATALOG] Request:', { id, type, extra: JSON.stringify(extra) });
        
        // Handle standard TV catalogs, Home-enabled TV catalogs, and Search catalogs
        let country = SUPPORTED_COUNTRIES.find(c => id === buildTvCatalogId(c.id));
        let isSearchCatalog = false;
        let isHomeCatalog = false;
        if (!country) {
            country = SUPPORTED_COUNTRIES.find(c => id === buildTvCatalogId(c.id, true));
            isHomeCatalog = !!country;
        }
        if (!country) {
            country = SUPPORTED_COUNTRIES.find(c => id === `vavoo_search_${c.id}`);
            isSearchCatalog = true;
        }
        if (!country) return { metas: [] };
        
        const searchQ: string = typeof (extra as any)?.search === 'string' ? String((extra as any).search).trim() : '';
        console.log('[CATALOG] Country:', country.id, '| searchQ:', JSON.stringify(searchQ), '| isSearchCatalog:', isSearchCatalog);
        
        // Search catalog requires a search query
        if (isSearchCatalog && !searchQ) return { metas: [] };
        
        // On-demand: fetch catalog for this country if not cached yet
        const items: any[] = await getOrFetchCountryCatalog(country.id);
        console.log('[CATALOG] Items from catalog:', items.length);
        const selectedGenre = extra && typeof (extra as any).genre === 'string' ? String((extra as any).genre) : undefined;
        const treatAsAll = isAllGenre(selectedGenre);
        const hasGenreKey = !!extra && Object.prototype.hasOwnProperty.call(extra, 'genre');
        // Do not return empty catalogs on initial Discover load.
        // If no genre/search is provided, return the full list for both legacy and home-enabled ids.
        // Use metas cache when possible
        const countryKey = country.id;
        type MetasCacheEntry = { updatedAt: number; metas: any[] };
        (globalThis as any).__vavooMetasCache = (globalThis as any).__vavooMetasCache || {};
        const metasCache: Record<string, MetasCacheEntry> = (globalThis as any).__vavooMetasCache;
        const isGuideRequest = !!(extra && typeof (extra as any).date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String((extra as any).date).trim()));
        const guideDateStr = isGuideRequest ? String((extra as any).date).trim() : null;
        const skipVal = (extra && typeof (extra as any).skip !== 'undefined') ? Math.max(0, parseInt(String((extra as any).skip), 10) || 0) : null;
        // Cache only the unfiltered full catalog (no search, no specific genre, no date, no skip)
        const useCache = (!selectedGenre || treatAsAll) && !searchQ && !isGuideRequest && skipVal === null;
        if (useCache) {
            const cached = metasCache[countryKey];
            if (cached && Array.isArray(cached.metas) && cached.metas.length > 0) {
                return { metas: cached.metas };
            }
        }
        // Grab EPG index only for Italy
        const enableEpg = epgOn(country.id);
        const epgIdx = enableEpg ? epg.getIndex() : null;
        // First pass: compute cleaned names
        const cleaned = items.map((it: any) => cleanupChannelName(it?.name || 'Unknown'));
        // Prepare array and sort with priority: SKY -> EUROSPORT -> DAZN -> A-Z
        let rows = items.map((it: any, idx: number) => ({ it, baseName: cleaned[idx] || 'Unknown' }));
        // Filter out channels belonging to banned categories (e.g., "Eventi Live")
        rows = rows.filter(r => {
            const hint = getResolvedHint(country.id, r.baseName);
            return !isBannedCategory(hint.cat);
        });
        if (selectedGenre && !treatAsAll) {
            rows = rows.filter(r => {
                const hint = getResolvedHint(country.id, r.baseName);
                const cat = hint.cat;
                return cat && normCatStr(cat) === normCatStr(selectedGenre);
            });
        }
        // Ricerca fuzzy con Levenshtein: ammette errori di battitura
        if (searchQ) {
            const qNorm = normalizeName(searchQ);
            const qTokens = qNorm.split(' ').filter(Boolean);
            // Soglia errori ammessi in base alla lunghezza della query
            const maxErrors = (len: number) => {
                if (len <= 3) return 0;
                if (len <= 5) return 1;
                if (len <= 8) return 2;
                return 3;
            };
            type ScoredRow = { row: typeof rows[0]; score: number };
            const scored: ScoredRow[] = [];
            for (const r of rows) {
                const n = normalizeName(r.baseName);
                const nWords = n.split(' ').filter(Boolean);
                // 1) Exact substring match (migliore)
                if (n.includes(qNorm)) { scored.push({ row: r, score: 0 }); continue; }
                // 2) Tutti i token della query presenti come sottostringa
                const allTokens = qTokens.length > 0 && qTokens.every(t => n.includes(t));
                if (allTokens) { scored.push({ row: r, score: 0.5 }); continue; }
                // 3) Levenshtein su tutta la stringa normalizzata
                const fullDist = levenshtein(qNorm, n);
                const allowed = maxErrors(qNorm.length);
                if (fullDist <= allowed) { scored.push({ row: r, score: fullDist }); continue; }
                // 4) Levenshtein per ogni token della query vs ogni parola del nome
                let tokenMatches = 0;
                let tokenScore = 0;
                for (const qt of qTokens) {
                    const tAllowed = maxErrors(qt.length);
                    let bestDist = qt.length + 1;
                    for (const nw of nWords) {
                        const d = levenshtein(qt, nw);
                        if (d < bestDist) bestDist = d;
                    }
                    // Controlla anche se il token è contenuto in qualche parola (prefisso)
                    for (const nw of nWords) {
                        if (nw.startsWith(qt) || qt.startsWith(nw)) { bestDist = 0; break; }
                    }
                    if (bestDist <= tAllowed) { tokenMatches++; tokenScore += bestDist; }
                }
                if (qTokens.length > 0 && tokenMatches === qTokens.length) {
                    scored.push({ row: r, score: 1 + tokenScore }); continue;
                }
                // 5) Fallback: Levenshtein su substring scorrevole del nome (per nomi lunghi)
                if (qNorm.length >= 3 && n.length > qNorm.length) {
                    let bestSub = qNorm.length;
                    for (let i = 0; i <= n.length - qNorm.length; i++) {
                        const sub = n.slice(i, i + qNorm.length);
                        const d = levenshtein(qNorm, sub);
                        if (d < bestSub) bestSub = d;
                    }
                    if (bestSub <= allowed) { scored.push({ row: r, score: 2 + bestSub }); continue; }
                }
            }
            // Ordina per score (piu basso = migliore corrispondenza)
            scored.sort((a, b) => a.score - b.score);
            rows = scored.map(s => s.row);
            console.log('[CATALOG] Search results:', rows.length, '| top 3:', rows.slice(0, 3).map(r => r.baseName));
        }
        // Ordinamento: se c'e ricerca, mantieni ordine per rilevanza; altrimenti priorita brand + A-Z
        if (!searchQ) {
            const priorityOf = (name: string): number => {
                const n = name.toLowerCase();
                if (/\bsky\b/.test(n)) return 0;
                if (/\beurosport\b/.test(n)) return 1;
                if (/\bdazn\b/.test(n)) return 2;
                return 3;
            };
            rows.sort((a, b) => {
                const pa = priorityOf(a.baseName);
                const pb = priorityOf(b.baseName);
                if (pa !== pb) return pa - pb;
                return a.baseName.localeCompare(b.baseName, 'it', { sensitivity: 'base' });
            });
        }
        // Group rows by baseName to create a single meta per channel with multiple streams
        const groups = new Map<string, { baseName: string; items: any[] }>();
        for (const r of rows) {
            const key = r.baseName;
            const g = groups.get(key) || { baseName: key, items: [] };
            g.items.push(r.it);
            groups.set(key, g);
        }
        const allGroups = Array.from(groups.values());
        const PAGE_SIZE = 100;
        let pagedGroups = allGroups;
        if (skipVal !== null) {
            if (skipVal >= allGroups.length) {
                return isGuideRequest
                    ? { metasDetailed: [], cacheMaxAge: 300, staleRevalidate: 1800, staleError: 604800 }
                    : { metas: [], cacheMaxAge: 300, staleRevalidate: 1800, staleError: 604800 };
            }
            pagedGroups = allGroups.slice(skipVal, skipVal + PAGE_SIZE);
        }

        // If Stremio native EPG guide is requested (date extra provided)
        if (isGuideRequest) {
            const metasDetailed = pagedGroups.map(({ baseName, items: groupItems }) => {
                const hint = getResolvedHint(country.id, baseName);
                const fallbackArt = fallbackPosterAbsUrl || TVVOO_FALLBACK_ABS;
                const actualLogoArt = hint.logo || undefined;
                const logoArt = actualLogoArt || getPlaceholderLogo(baseName);
                const posterArt = country.id === 'it'
                    ? getItalyCoverPortrait(baseName) || getItalyGeneratedCoverPortrait(baseName) || actualLogoArt || getPlaceholderPoster(baseName)
                    : getWorldCoverPortrait(baseName) || actualLogoArt || getPlaceholderPoster(baseName);
                const backgroundArt = country.id === 'it'
                    ? getItalyCoverLandscape(baseName) || getItalyGeneratedCoverLandscape(baseName) || actualLogoArt || fallbackArt || undefined
                    : getWorldCoverLandscape(baseName) || actualLogoArt || fallbackArt || undefined;
                const cat = hint.cat;
                const channelId = `vavoo_${encodeURIComponent(baseName)}|group:${country.id}`;

                let videos: any[] = [];
                if (enableEpg && epg && typeof epg.getProgrammesForDate === 'function') {
                    const key = normalizeChannelName(baseName);
                    const candidates = epgIdx?.nameToIds?.[key] || [];
                    videos = epg.getProgrammesForDate(candidates, guideDateStr!, channelId);
                }

                return {
                    id: channelId,
                    type: 'tv',
                    name: baseName,
                    poster: posterArt || actualLogoArt || getPlaceholderPoster(baseName),
                    posterShape: 'square' as any,
                    logo: logoArt || getPlaceholderLogo(baseName),
                    background: backgroundArt || actualLogoArt || fallbackArt || undefined,
                    genres: (cat && !isBannedCategory(cat)) ? [cat] : undefined,
                    behaviorHints: {
                        isLive: true,
                        hasScheduledVideos: videos.length > 0
                    },
                    videos
                };
            });
            return {
                metasDetailed,
                cacheMaxAge: 300,
                staleRevalidate: 1800,
                staleError: 604800
            };
        }

        // Build metas (one per baseName group)
        const metas = pagedGroups.map(({ baseName, items: groupItems }) => {
            const hint = getResolvedHint(country.id, baseName);
            const fallbackArt = fallbackPosterAbsUrl || TVVOO_FALLBACK_ABS;
            const actualLogoArt = hint.logo || undefined;
            const logoArt = actualLogoArt || getPlaceholderLogo(baseName);
            const posterArt = country.id === 'it'
                ? getItalyCoverPortrait(baseName) || getItalyGeneratedCoverPortrait(baseName) || actualLogoArt || getPlaceholderPoster(baseName)
                : getWorldCoverPortrait(baseName) || actualLogoArt || getPlaceholderPoster(baseName);
            const backgroundArt = country.id === 'it'
                ? getItalyCoverLandscape(baseName) || getItalyGeneratedCoverLandscape(baseName) || actualLogoArt || fallbackArt || undefined
                : getWorldCoverLandscape(baseName) || actualLogoArt || fallbackArt || undefined;
            const cat = hint.cat;
            // EPG (Italy only)
            let description: string | undefined = undefined;
            if (enableEpg && epgIdx) {
                try {
                    const key = normalizeChannelName(baseName);
                    const candidates = epgIdx.nameToIds?.[key] || [];
                    let nowTitle: string | undefined;
                    let nowDesc: string | undefined;
                    let nextTitle: string | undefined;
                    let nextDesc: string | undefined;
                    let usedChId: string | undefined;
                    const short = (s?: string) => {
                        if (!s) return '';
                        const t = s.trim();
                        const MAX = 280;
                        return t.length > MAX ? t.slice(0, MAX) : t;
                    };
                    for (const chId of candidates) {
                        const nn = epgIdx.nowNext?.[chId];
                        if (nn?.now && !nowTitle) { nowTitle = nn.now.title; nowDesc = nn.now.desc; usedChId ||= chId; }
                        if (nn?.next && !nextTitle) { nextTitle = nn.next.title; nextDesc = nn.next.desc; usedChId ||= chId; }
                        if (nowTitle && nextTitle) break;
                    }
                    try {
                        const sameText = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
                        const ch = usedChId && epgIdx.byChannel ? epgIdx.byChannel[usedChId] : undefined;
                        if (ch && ch.length) {
                            const nowMs = Date.now();
                            let curIdx = -1;
                            for (let i = 0; i < ch.length; i++) {
                                const p = ch[i];
                                if (nowMs >= p.start && nowMs < p.stop) { curIdx = i; break; }
                            }
                            const findDistinctNext = (startIdx: number, nowT?: string) => {
                                for (let j = Math.max(0, startIdx + 1); j < ch.length; j++) {
                                    const cand = ch[j];
                                    if (!nowT || !sameText(cand.title, nowT)) return cand;
                                }
                                return undefined;
                            };
                            const candidate = findDistinctNext(curIdx, nowTitle);
                            if ((!nextTitle && candidate) || (candidate && nowTitle && sameText(nextTitle, nowTitle))) {
                                nextTitle = candidate.title;
                                nextDesc = candidate.desc;
                            }
                            if (nextTitle && nowTitle && sameText(nextTitle, nowTitle)) {
                                nextTitle = undefined; nextDesc = undefined;
                            }
                        }
                    } catch { }
                    const reduce15 = (s?: string) => {
                        if (!s) return '';
                        const t = s.trim();
                        const cut = Math.max(0, Math.floor(t.length * 0.85));
                        return t.slice(0, cut);
                    };
                    const nowDescReduced = reduce15(nowDesc);
                    if (nowTitle || nowDesc || nextTitle || nextDesc) {
                        const parts = [] as string[];
                        if (nowTitle || nowDescReduced) parts.push(`🔴 ${[nowTitle, short(nowDescReduced)].filter(Boolean).join(' — ')}`);
                        if (nextTitle || nextDesc) parts.push(`➡️ ${[nextTitle, short(nextDesc)].filter(Boolean).join(' — ')}`);
                        description = parts.join('  •  ');
                    }
                } catch { }
            }
            return {
                id: `vavoo_${encodeURIComponent(baseName)}|group:${country.id}`,
                type: 'tv',
                name: baseName,
                poster: posterArt || actualLogoArt || getPlaceholderPoster(baseName),
                posterShape: 'square' as any,
                logo: logoArt || getPlaceholderLogo(baseName),
                background: backgroundArt || actualLogoArt || fallbackArt || undefined,
                description,
                genres: (cat && !isBannedCategory(cat)) ? [cat] : undefined,
                behaviorHints: {
                    isLive: true
                }
            };
        });
        if (useCache) {
            // Only store non-empty results to avoid persisting a transient empty state
            if (metas.length > 0) metasCache[countryKey] = { updatedAt: Date.now(), metas };
        }
        return { metas, cacheMaxAge: 300 };
    } catch (e) {
        console.error('Catalog error:', e);
        return { metas: [] };
    }
});

// Optional Meta handler: provide basic meta for a given id (some clients request meta before streams)
builder.defineMetaHandler(async ({ type, id }: { type: string; id: string }) => {
    if (type !== 'tv') return { meta: null as any };
    if (!id.startsWith('vavoo')) return { meta: null as any };
    try {
        // Parse id just like in stream handler
        let rest = '';
        if (id.startsWith('vavoo:')) rest = id.slice('vavoo:'.length);
        else if (id.startsWith('vavoo_')) rest = id.slice('vavoo_'.length);
        else if (id.startsWith('vavoo')) rest = id.slice('vavoo'.length);
        const [nameEnc, urlEnc] = (rest || '').split('|');
        const name = decodeURIComponent(nameEnc || 'Unknown');
        const vavooUrl = decodeURIComponent(urlEnc || '');
        const isGroup = vavooUrl.startsWith('group:');
        // Try to infer a country by URL from cache
        const guessCountryIdByUrl = (u: string): string | null => {
            for (const [cid, arr] of Object.entries(currentCache.countries)) {
                if ((arr as any[]).some(it => (it?.url || '') === u)) return cid;
            }
            return null;
        };
        // Remove duplicate suffix we add in catalog (e.g., " (1)", " (2)" or legacy " 1") for better matching
        const baseName = cleanupChannelName(name);
        const cid = isGroup ? (vavooUrl.split(':')[1] || null) : (vavooUrl ? guessCountryIdByUrl(vavooUrl) : null);
        const fallbackArt = fallbackPosterAbsUrl || TVVOO_FALLBACK_ABS;
        let actualLogoArt: string | undefined;
        if (cid) {
            actualLogoArt = (cid === 'it' ? findBestLogo(cid, baseName) : findStaticLogo(cid, baseName)) || undefined;
        } else {
            actualLogoArt = findBestLogoAny(baseName) || undefined;
        }
        const logoArt = actualLogoArt || getPlaceholderLogo(baseName);
        const poster = cid === 'it'
            ? getItalyCoverPortrait(baseName) || getItalyGeneratedCoverPortrait(baseName) || actualLogoArt || getPlaceholderPoster(baseName)
            : getWorldCoverPortrait(baseName) || actualLogoArt || getPlaceholderPoster(baseName);
        const background = cid === 'it'
            ? getItalyCoverLandscape(baseName) || getItalyGeneratedCoverLandscape(baseName) || actualLogoArt || fallbackArt || undefined
            : getWorldCoverLandscape(baseName) || actualLogoArt || fallbackArt || undefined;
        // Try to enrich with EPG now/next only for Italy
        let nowTitle: string | undefined;
        let nowDesc: string | undefined;
        let nextTitle: string | undefined;
        let nextDesc: string | undefined;
        if (epgOn(cid)) {
            const idx = epg.getIndex();
            const key = normalizeChannelName(baseName);
            const candidates = idx.nameToIds?.[key] || [];
            let usedChId: string | undefined;
            const short = (s?: string) => {
                if (!s) return '';
                const t = s.trim();
                const MAX = 400; // doubled from 200
                return t.length > MAX ? t.slice(0, MAX) : t;
            };
            for (const chId of candidates) {
                const nn = idx.nowNext?.[chId];
                if (nn?.now && !nowTitle) { nowTitle = nn.now.title; nowDesc = nn.now.desc; usedChId ||= chId; }
                if (nn?.next && !nextTitle) { nextTitle = nn.next.title; nextDesc = nn.next.desc; usedChId ||= chId; }
                if (nowTitle && nextTitle) break;
            }
            // Ensure next is different; fallback scan on channel schedule
            try {
                const sameText = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
                const ch = usedChId ? idx.byChannel[usedChId] : undefined;
                if (ch && ch.length) {
                    const nowMs = Date.now();
                    let curIdx = -1;
                    for (let i = 0; i < ch.length; i++) {
                        const p = ch[i];
                        if (nowMs >= p.start && nowMs < p.stop) { curIdx = i; break; }
                    }
                    const findDistinctNext = (startIdx: number, nowT?: string) => {
                        for (let j = Math.max(0, startIdx + 1); j < ch.length; j++) {
                            const cand = ch[j];
                            if (!nowT || !sameText(cand.title, nowT)) return cand;
                        }
                        return undefined;
                    };
                    const candidate = findDistinctNext(curIdx, nowTitle);
                    if ((!nextTitle && candidate) || (candidate && nowTitle && sameText(nextTitle, nowTitle))) {
                        nextTitle = candidate.title;
                        nextDesc = candidate.desc;
                    }
                    if (nextTitle && nowTitle && sameText(nextTitle, nowTitle)) {
                        nextTitle = undefined; nextDesc = undefined;
                    }
                }
            } catch { }
            // Reduce current description by ~15%
            const reduce15 = (s?: string) => {
                if (!s) return '';
                const t = s.trim();
                const cut = Math.max(0, Math.floor(t.length * 0.85));
                return t.slice(0, cut);
            };
            nowDesc = reduce15(nowDesc);
        }
        vdbg('META', { id, name, vavooUrl });
        const metaOut: any = { id, type: 'tv', name, poster: poster || actualLogoArt || getPlaceholderPoster(baseName), posterShape: 'poster' as any, logo: logoArt || getPlaceholderLogo(baseName), background: background || actualLogoArt || fallbackArt || undefined };
        if (cid) {
            const cat = cid === 'it' ? findBestCategory(cid, baseName) : findStaticCategory(cid, baseName);
            if (cat && !isBannedCategory(cat)) metaOut.genres = [cat];
        }
        if (epgOn(cid) && (nowTitle || nowDesc || nextTitle || nextDesc)) {
            const parts = [] as string[];
            const shortDesc = (s?: string) => {
                if (!s) return '';
                const t = s.trim();
                const MAX = 400; // doubled from 200
                return t.length > MAX ? t.slice(0, MAX) : t;
            };
            if (nowTitle || nowDesc) parts.push(`🔴 ${[nowTitle, shortDesc(nowDesc)].filter(Boolean).join(' — ')}`);
            if (nextTitle || nextDesc) parts.push(`➡️ ${[nextTitle, shortDesc(nextDesc)].filter(Boolean).join(' — ')}`);
            metaOut.description = parts.join(' • ');
        }
        let metaVideos: any[] = [];
        if (epgOn(cid) && epg && typeof epg.getUpcomingProgrammes === 'function') {
            const key = normalizeChannelName(baseName);
            const idx = epg.getIndex();
            const candidates = idx?.nameToIds?.[key] || [];
            metaVideos = epg.getUpcomingProgrammes(candidates, id, 24);
        }
        metaOut.behaviorHints = {
            isLive: true,
            hasScheduledVideos: metaVideos.length > 0
        };
        if (metaVideos.length > 0) {
            metaOut.videos = metaVideos;
        }
        return { meta: metaOut as any, cacheMaxAge: 300, staleRevalidate: 1800, staleError: 604800 };
    } catch (e) {
        return { meta: null as any };
    }
});

// Stream handler: resolve using viewer IP via ipLocation in ping signature
// Keep a short-lived map from stream id -> last seen client IP (filled by Express middleware below)
const lastIpByStreamId = new Map<string, { ip: string; ts: number }>();
// Keep a short-lived map from stream id -> last seen MediaFlow config (mfu/mfp) parsed by Express middleware
const lastMfByStreamId = new Map<string, { url: string; psw: string; ts: number }>();
// Keep a short-lived map from stream id -> last seen cfg path segment (e.g. "it-cln") filled by Express middleware
const lastCfgByStreamId = new Map<string, { cfg: string; ts: number }>();


builder.defineStreamHandler(async ({ id }: { id: string }, req: any) => {
    try {
        const fullId = id;
        const cleanId = (id || '').replace(/:epg:.*$/, '');
        id = cleanId;
        // Accept both 'vavoo:<...>' (legacy) and 'vavoo_<...>' (current)
        let rest = '';
        if (id.startsWith('vavoo:')) rest = id.slice('vavoo:'.length);
        else if (id.startsWith('vavoo_')) rest = id.slice('vavoo_'.length);
        else return { streams: [] };
        const [nameEnc, urlEnc] = (rest || '').split('|');
        const name = decodeURIComponent(nameEnc || '');
        const urlDec = decodeURIComponent(urlEnc || '');
        const vavooUrl = urlDec;
        // Group mode: id like vavoo_<baseName>|group:<cid>
        const isGroup = urlDec.startsWith('group:');
        const groupCid = isGroup ? urlDec.split(':')[1] : '';
        // Per-request proxy override via cfg path segments: /cfg-...-mfu_<b64url>-mfp_<b64url>/stream/...
        let mfUrl: string | null = null;
        let mfPsw: string | null = null;
        let cfgSeg = '';
        try {
            const seenCfg = lastCfgByStreamId.get(fullId) || lastCfgByStreamId.get(cleanId);
            if (seenCfg && (Date.now() - seenCfg.ts) < 120000) {
                cfgSeg = seenCfg.cfg;
            }
            console.log('[STREAM] cfgSeg:', cfgSeg, '| cfgCached:', !!cfgSeg);
            // Stop at the next token boundary (-mfp_ for mfu; end for mfp)
            // Match tokens at hyphen boundaries to avoid accidental spillover
            const mfu = cfgSeg.match(/(?:^|-)mfu_([A-Za-z0-9_-]+?)(?=-mfp_|$)/);
            const mfp = cfgSeg.match(/(?:^|-)mfp_([A-Za-z0-9_-]+?)(?=$)/);
            if (mfu && mfu[1]) mfUrl = sanitizeBaseUrl(fromB64UrlSafe(mfu[1])) || null;
            if (mfp && mfp[1]) mfPsw = fromB64UrlSafe(mfp[1]) || null;
        } catch { }
        // Detect "-cln" (show clean alongside proxy) flag in cfg path
        const showClean = /(?:^|-)cln(?:-|$)/i.test(cfgSeg);
        // Detect "-pxt_mfl" flag: when set, build proxy URLs in Mediaflow extractor format
        // (default = easyproxy / classic /proxy/hls/manifest.m3u8 path)
        const useMediaflowExtractor = /(?:^|-)pxt_mfl(?:-|$)/i.test(cfgSeg);
        // If mfUrl is set but password is missing, use placeholder
        if (mfUrl && !mfPsw) mfPsw = 'password';
        console.log('[STREAM] showClean:', showClean, '| mfUrl:', !!mfUrl, '| mfPsw:', !!mfPsw, '| proxyType:', useMediaflowExtractor ? 'mediaflow' : 'easyproxy');
        const buildUserProxyUrl = (origUrl: string): string => {
            if (useMediaflowExtractor) {
                return buildMediaflowExtractorUrl(origUrl, { baseUrl: mfUrl as string, password: mfPsw as string });
            }
            return buildProxyUrl(origUrl, { baseUrl: mfUrl as string, password: mfPsw as string });
        };
        const buildCleanBehaviorHints = (_hdrs?: Record<string, string>) => ({
            isLive: true
        });
        // Fallback: only use cached mfu/mfp if request lacks cfg context entirely, or had proxy tokens
        // Do NOT reuse cached proxy when current request has a cfg without mfu/mfp (clean path)
        if ((!mfUrl || !mfPsw) && id) {
            try {
                const hasCfgPrefix = !!cfgSeg;
                const hasProxyTokens = /(?:^|-)mfu_|(?:^|-)mfp_/.test(cfgSeg);
                const allowCache = !hasCfgPrefix || hasProxyTokens;
                if (allowCache) {
                    const seen = lastMfByStreamId.get(fullId) || lastMfByStreamId.get(cleanId);
                    if (seen && (Date.now() - seen.ts) < 120000) {
                        if (!mfUrl) mfUrl = seen.url;
                        if (!mfPsw) mfPsw = seen.psw;
                    }
                }
            } catch { }
        }
        // If group: build streams from all URLs that match this base channel name in the selected country
        if (isGroup) {
            const cid = groupCid;
            const items = await getOrFetchCountryCatalog(cid);
            const baseName = cleanupChannelName(name);
            const matches = items.filter(it => cleanupChannelName(it.name) === baseName);
            const streams: Stream[] = [];
            const clientIp = getClientIpFromReq(req as any) || lastIpByStreamId.get(id)?.ip || null;
            const defaultHdrs = { 'User-Agent': VAVOO_API_UA, 'Referer': 'https://vavoo.to/', 'Origin': 'https://vavoo.to' } as Record<string, string>;
            for (let i = 0; i < matches.length; i++) {
                const it = matches[i];
                const title = matches.length > 1 ? `${name} (${i + 1})` : name;
                // Mode 1: MFP proxy → Proxy (+ optional Clean)
                if (mfUrl && mfPsw) {
                    const proxied = buildUserProxyUrl(it.url);
                    streams.push({ name: 'Proxy', title: `[🛰️] ${title}` as any, url: proxied });
                    if (showClean) {
                        try {
                            const resolved = await resolveVavooCleanUrl(it.url, clientIp);
                            if (resolved) {
                                const hdrs = resolved.headers || defaultHdrs;
                                streams.push({ name: 'Vavoo', title: `[🏠] ${title}`, url: resolved.url, behaviorHints: buildCleanBehaviorHints(hdrs) as any });
                            }
                        } catch { }
                    }
                } else if (isProxyEnabled()) {
                    const proxied = wrapStreamUrl(it.url);
                    streams.push({ name: 'Proxy', title: `[🛰️] ${title}` as any, url: proxied });
                    if (showClean) {
                        try {
                            const resolved = await resolveVavooCleanUrl(it.url, clientIp);
                            if (resolved) {
                                const hdrs = resolved.headers || defaultHdrs;
                                streams.push({ name: 'Vavoo', title: `[🏠] ${title}`, url: resolved.url, behaviorHints: buildCleanBehaviorHints(hdrs) as any });
                            }
                        } catch { }
                    }
                } else {
                    // Default (no proxy): No-Freeze (auto-refresh) + Clean fallback
                    const store = requestContext.getStore();
                    const currentHost = store?.host || lastRequestHost || 'https://test2.pizzapi.uk';
                    const noFreezeUrl = `${currentHost}/live/manifest.m3u8?url=${encodeURIComponent(it.url)}`;
                    streams.push({
                        name: 'NoFreeze',
                        title: `[⚡] ${title} (No-Freeze)` as any,
                        url: noFreezeUrl,
                        behaviorHints: { isLive: true } as any
                    });
                    try {
                        const resolved = await resolveVavooCleanUrl(it.url, clientIp);
                        if (resolved) {
                            const hdrs = resolved.headers || defaultHdrs;
                            streams.push({ name: 'Vavoo', title: `[🏠] ${title} (Clean)`, url: resolved.url, behaviorHints: buildCleanBehaviorHints(hdrs) as any });
                        }
                    } catch { }
                }
            }
            // Extra fallback: direct play3 links from the public live2 index
            try {
                const play3 = await play3UrlsFor(cid, baseName);
                // Cap V2 so a slow mirror never delays NoFreeze/Clean
                const v2 = await Promise.race([
                    Promise.all(play3.map(u => resolveVavooV2(u).catch(() => null))),
                    new Promise<(string | null)[]>(r => setTimeout(() => r([]), 6000)),
                ]);
                v2.forEach((u, i) => {
                    if (!u) return;
                    const t = play3.length > 1 ? `${name} (${i + 1})` : name;
                    streams.push({ name: 'Vavoo', title: `[🔓] ${t} (V2)` as any, url: u, behaviorHints: buildCleanBehaviorHints(defaultHdrs) as any });
                });
                play3.forEach((u, i) => {
                    const t = play3.length > 1 ? `${name} (${i + 1})` : name;
                    streams.push({ name: 'Vavoo', title: `[▶️] ${t} (Play3)` as any, url: u, behaviorHints: buildCleanBehaviorHints(defaultHdrs) as any });
                });
            } catch { }
            const store = requestContext.getStore();
            const currentReqUrl = store?.url || lastRequestUrl || '';
            const currentHost = store?.host || lastRequestHost || 'https://tvvoo.stremio-italia.eu';
            const isFreeMode = !!(store?.isFreeMode || /(?:^|\/)free(?:\/|$)/i.test(currentReqUrl.split('?')[0] || ''));
            if (streams.length > 0 && !isFreeMode) {
                const donStream = await getDonationStream(currentHost, { isFreeMode, lang: cid === 'it' ? 'it' : 'en' });
                if (donStream) streams.unshift(donStream);
            }
            return { streams };
        }
        // Single stream mode: return all stream types for this vavoo URL
        const streams: Stream[] = [];
        let clientIp = getClientIpFromReq(req as any);
        if (!clientIp) clientIp = lastIpByStreamId.get(id)?.ip || null;
        // Stale-cache cleanup
        const now = Date.now();
        for (const [k, v] of Array.from(lastIpByStreamId.entries())) {
            if (now - v.ts > 120000) lastIpByStreamId.delete(k);
        }
        for (const [k, v] of Array.from(lastMfByStreamId.entries())) {
            if (now - v.ts > 120000) lastMfByStreamId.delete(k);
        }
        for (const [k, v] of Array.from(lastCfgByStreamId.entries())) {
            if (now - v.ts > 120000) lastCfgByStreamId.delete(k);
        }
        const defaultHdrs = { 'User-Agent': VAVOO_API_UA, 'Referer': 'https://vavoo.to/', 'Origin': 'https://vavoo.to' } as Record<string, string>;
        // Mode 1: MFP proxy → Proxy (+ optional Clean)
        if (vavooUrl && mfUrl && mfPsw) {
            const proxied = buildUserProxyUrl(vavooUrl);
            streams.push({ name: 'Proxy', title: `[🛰️] ${name}` as any, url: proxied });
            if (showClean) {
                vdbg('STREAM', { name, vavooUrl, clientIp });
                try {
                    const resolved = await resolveVavooCleanUrl(vavooUrl, clientIp);
                    if (resolved) {
                        const hdrs = resolved.headers || defaultHdrs;
                        streams.push({ name: 'Vavoo', title: `[🏠] ${name}`, url: resolved.url, behaviorHints: buildCleanBehaviorHints(hdrs) as any });
                    }
                } catch { }
            }
        } else if (isProxyEnabled() && vavooUrl) {
            const proxied = wrapStreamUrl(vavooUrl);
            streams.push({ name: 'Proxy', title: `[🛰️] ${name}` as any, url: proxied });
            if (showClean) {
                vdbg('STREAM', { name, vavooUrl, clientIp });
                try {
                    const resolved = await resolveVavooCleanUrl(vavooUrl, clientIp);
                    if (resolved) {
                        const hdrs = resolved.headers || defaultHdrs;
                        streams.push({ name: 'Vavoo', title: `[🏠] ${name}`, url: resolved.url, behaviorHints: buildCleanBehaviorHints(hdrs) as any });
                    }
                } catch { }
            }
        } else if (vavooUrl) {
            // Default (no proxy): No-Freeze (auto-refresh) + Clean fallback
            const store = requestContext.getStore();
            const currentHost = store?.host || lastRequestHost || 'https://test2.pizzapi.uk';
            const noFreezeUrl = `${currentHost}/live/manifest.m3u8?url=${encodeURIComponent(vavooUrl)}`;
            streams.push({
                name: 'NoFreeze',
                title: `[⚡] ${name} (No-Freeze)` as any,
                url: noFreezeUrl,
                behaviorHints: { isLive: true } as any
            });
            vdbg('STREAM', { name, vavooUrl, clientIp });
            try {
                const resolved = await resolveVavooCleanUrl(vavooUrl, clientIp);
                if (resolved) {
                    const hdrs = resolved.headers || defaultHdrs;
                    streams.push({ name: 'Vavoo', title: `[🏠] ${name} (Clean)`, url: resolved.url, behaviorHints: buildCleanBehaviorHints(hdrs) as any });
                }
            } catch { }
        }

        const store = requestContext.getStore();
        const currentReqUrl = store?.url || lastRequestUrl || '';
        const currentHost = store?.host || lastRequestHost || 'https://tvvoo.stremio-italia.eu';
        const isFreeMode = !!(store?.isFreeMode || /(?:^|\/)free(?:\/|$)/i.test(currentReqUrl.split('?')[0] || ''));
        if (streams.length > 0 && !isFreeMode) {
            const lang = /group:it/i.test(id) ? 'it' : 'en';
            const donStream = await getDonationStream(currentHost, { isFreeMode, lang });
            if (donStream) streams.unshift(donStream);
        }
        return { streams };
    } catch (e) {
        console.error('Stream error:', e);
        return { streams: [] };
    }
});

// Minimal install/landing page
const router = getRouter(builder.getInterface());
const app = express();
app.set('trust proxy', true);

// AsyncLocalStorage context for request-scoped host and url
const requestContext = new AsyncLocalStorage<{ host: string; url: string; isFreeMode: boolean }>();
let lastRequestHost = '';
let lastRequestUrl = '';

// Global CORS for Stremio Web and clients that require it
app.use((req: Request, res: Response, next: NextFunction) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const hostStr = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    const hostUrl = hostStr ? `${proto}://${hostStr}` : '';
    const reqUrl = req.originalUrl || req.url || '';

    if (hostUrl) lastRequestHost = hostUrl;
    if (reqUrl) lastRequestUrl = reqUrl;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*'); // Allow all headers
    if (req.method === 'OPTIONS') return res.sendStatus(204);

    const reqPath = (reqUrl.split('?')[0] || '');
    const isFreeMode = /(?:^|\/)free(?:\/|$)/i.test(reqPath);
    requestContext.run({ host: hostUrl, url: reqUrl, isFreeMode }, () => {
        next();
    });
});
// Serve static assets from dist (landing.html, tvvoo.png)
app.use(express.static(__dirname, { etag: false, maxAge: 0 }));
// Compute absolute URL for fallback poster/logo on each request
const FALLBACK_POSTER_FILE = path.join(__dirname, 'tvvoo.png');
// Always use absolute raw GitHub URL for fallback artwork
let fallbackPosterAbsUrl = TVVOO_FALLBACK_ABS;
// Force fresh fetches from Stremio clients and support both query-based and path-based entry config
// Path-based: /key1=val1&key2=val2/manifest.json
// Safe Path-based (recommended): /cfg-it-uk-fr/manifest.json or /cfg-it-uk-fr/free/manifest.json

// --- MANIFEST-ONLY NO-FREEZE MANAGER ---
interface LiveStreamSession {
    playUrl: string;
    clientIp: string | null;
    streamUrl: string;
    baseUrl: string;
    validUntil: number;
    lastFetchedAt: number;
    lastManifest: string | null;
    lastManifestTime: number;
    refreshPromise: Promise<LiveStreamSession> | null;
}

class LiveManifestManager {
    private sessions: Map<string, LiveStreamSession> = new Map();

    constructor() {
        const interval = setInterval(() => this.cleanup(), 10 * 60 * 1000);
        if (typeof (interval as any).unref === 'function') {
            (interval as any).unref();
        }
    }

    private getKey(playUrl: string, clientIp: string | null): string {
        return `${playUrl}:${clientIp || 'default'}`;
    }

    private cleanup(): void {
        const now = Date.now();
        for (const [k, s] of this.sessions.entries()) {
            if (now - s.lastFetchedAt > 45 * 60 * 1000) {
                this.sessions.delete(k);
            }
        }
    }

    public async getLiveManifest(
        playUrl: string,
        clientIp: string | null,
        resolveFn: (url: string, ip: string | null) => Promise<{ url: string; headers?: Record<string, string>; validUntil?: number } | null>
    ): Promise<string> {
        const key = this.getKey(playUrl, clientIp);
        let session = this.sessions.get(key);
        const now = Date.now();

        // 1. Initial resolution if session does not exist or token has completely expired
        if (!session || session.validUntil <= now) {
            session = await this.refreshSession(session, playUrl, clientIp, resolveFn);
        } else if ((session.validUntil - now) < 5 * 60 * 1000 && !session.refreshPromise) {
            // 2. Proactive non-blocking background token renewal when < 5 mins left
            // Does NOT block the current request — player keeps receiving manifests seamlessly
            this.refreshSession(session, playUrl, clientIp, resolveFn).catch(err => {
                console.warn(`[LiveManifest] Background token renewal error:`, err?.message);
            });
        }

        session.lastFetchedAt = now;

        // 3. Fast throttle for rapid repeated manifest requests (< 1.5 seconds)
        if (session.lastManifest && (now - session.lastManifestTime) < 1500) {
            return session.lastManifest;
        }

        const fetchUpstream = async (streamUrl: string): Promise<string> => {
            const res = await fetch(streamUrl, {
                headers: {
                    'User-Agent': 'VAVOO/2.6',
                    'Accept': '*/*'
                },
                agent: getAgent(streamUrl),
                timeout: 3500
            } as any);
            if (res.status === 403 || res.status === 401) {
                throw new Error(`Upstream auth error: ${res.status}`);
            }
            if (!res.ok) {
                throw new Error(`Upstream error: ${res.status}`);
            }
            return await res.text();
        };

        let rawM3u8: string;
        try {
            rawM3u8 = await fetchUpstream(session.streamUrl);
        } catch (err: any) {
            console.warn(`[LiveManifest] Upstream fetch issue (${err.message}) for ${playUrl.substring(0, 80)}`);

            // If we have an existing recent manifest (< 10 seconds), serve it immediately to prevent player buffer stall!
            if (session.lastManifest && (now - session.lastManifestTime) < 10000) {
                if (err.message && (err.message.includes('auth error') || err.message.includes('403') || err.message.includes('401'))) {
                    this.refreshSession(session, playUrl, clientIp, resolveFn).catch(() => {});
                }
                return session.lastManifest;
            }

            // Otherwise refresh synchronously
            session = await this.refreshSession(session, playUrl, clientIp, resolveFn);
            rawM3u8 = await fetchUpstream(session.streamUrl);
        }

        const rewritten = this.rewrite(rawM3u8, session.baseUrl);
        session.lastManifest = rewritten;
        session.lastManifestTime = Date.now();
        return rewritten;
    }

    private async refreshSession(
        current: LiveStreamSession | undefined,
        playUrl: string,
        clientIp: string | null,
        resolveFn: (url: string, ip: string | null) => Promise<{ url: string; headers?: Record<string, string>; validUntil?: number } | null>
    ): Promise<LiveStreamSession> {
        if (current?.refreshPromise) {
            return current.refreshPromise;
        }

        const task = (async (): Promise<LiveStreamSession> => {
            const resolved = await resolveFn(playUrl, clientIp);
            if (!resolved || !resolved.url) {
                throw new Error('Failed to resolve Vavoo stream URL');
            }

            const streamUrl = resolved.url;
            const lastSlash = streamUrl.lastIndexOf('/');
            const baseUrl = lastSlash !== -1 ? streamUrl.substring(0, lastSlash + 1) : streamUrl;
            const validUntil = resolved.validUntil || (Date.now() + 20 * 60 * 1000);

            const updated: LiveStreamSession = {
                playUrl,
                clientIp,
                streamUrl,
                baseUrl,
                validUntil,
                lastFetchedAt: Date.now(),
                lastManifest: current?.lastManifest || null,
                lastManifestTime: current?.lastManifestTime || 0,
                refreshPromise: null
            };

            const secLeft = Math.round((validUntil - Date.now()) / 1000);
            console.log(`[LiveManifest] Session refreshed for ${playUrl} (valid for ~${secLeft}s)`);
            return updated;
        })();

        if (current) current.refreshPromise = task;

        try {
            const res = await task;
            const key = this.getKey(playUrl, clientIp);
            this.sessions.set(key, res);
            return res;
        } finally {
            if (current) current.refreshPromise = null;
        }
    }

    private rewrite(raw: string, baseUrl: string): string {
        const lines = raw.split(/\r?\n/);
        return lines.map(line => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
                return line;
            }
            try {
                return new URL(trimmed, baseUrl).toString();
            } catch {
                return line;
            }
        }).join('\n');
    }
}

const liveManifestManager = new LiveManifestManager();

// --- END MANIFEST-ONLY NO-FREEZE MANAGER ---

// Live M3U8 Manifest Proxy Endpoint (Auto token renewal, 0% video bandwidth)
app.get(['/live/manifest.m3u8', '/:cfg/live/manifest.m3u8', '/cfg-:cfg/live/manifest.m3u8'], async (req: Request, res: Response) => {
    const playUrl = String(req.query.url || '');
    if (!playUrl) {
        return res.status(400).send('Missing url parameter');
    }
    const clientIp = getClientIpFromReq(req);
    try {
        const m3u8 = await liveManifestManager.getLiveManifest(playUrl, clientIp, resolveVavooCleanUrl);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(m3u8);
    } catch (err: any) {
        console.error('[LiveManifest] Error serving live manifest:', err?.message);
        try {
            const resolved = await resolveVavooCleanUrl(playUrl, clientIp);
            if (resolved?.url) {
                return res.redirect(302, resolved.url);
            }
        } catch {}
        res.status(500).send('Error generating live stream manifest');
    }
});

app.get(['/cfg-:cfg/free/manifest.json', '/cfg-:cfg/force/manifest.json', '/cfg-:cfg/manifest.json'], (req: Request, res: Response) => {
    try {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        const raw = String(req.params.cfg || '');
        // Split include/exclude by "-ex-" delimiter (case-insensitive)
        const [incPart, excPart] = raw.split(/-ex-/i);
        const incTokens = (incPart || '').split('-').map(s => s.trim()).filter(Boolean);
        const excTokens = (excPart || '').split('-').map(s => s.trim()).filter(Boolean);
        // Extract any mfu/mfp tokens and remove them from the country lists
        const incStr = incTokens.join('-');
        const mfu = incStr.match(/(?:^|-)mfu_([A-Za-z0-9_-]+?)(?=-mfp_|$)/);
        const mfp = incStr.match(/(?:^|-)mfp_([A-Za-z0-9_-]+?)(?=$)/);
        // Now filter out the mfu_/mfp_ tokens and 'res' flag from tokens arrays so they aren't treated as country codes
        const isProxyToken = (tok: string) => /^mfu_[A-Za-z0-9_-]+$|^mfp_[A-Za-z0-9_-]+$/i.test(tok);
        const isSpecialToken = (tok: string) => isProxyToken(tok) || tok.toLowerCase() === 'cln' || tok.toLowerCase() === 'pxt_mfl' || tok.toLowerCase() === HOME_CATALOG_TOKEN;
        const incList = incTokens.filter(t => !isSpecialToken(t));
        const excList = excTokens.filter(t => !isSpecialToken(t));
        const showHomeCatalog = incTokens.some(t => t.toLowerCase() === HOME_CATALOG_TOKEN);
        // Validate against supported country ids
        const validIds = new Set(SUPPORTED_COUNTRIES.map(c => c.id));
        const include = incList.map(id => id.toLowerCase()).filter(id => validIds.has(id));
        const exclude = excList.map(id => id.toLowerCase()).filter(id => validIds.has(id));
        const countries = SUPPORTED_COUNTRIES.filter(c => (include.length ? include.includes(c.id) : true) && !exclude.includes(c.id));
        // Detect optional embedded proxy segments in cfg string: ...-mfu_<b64url>-mfp_<b64url>
        let mfUrl = '';
        let mfPsw = '';
        if (mfu && mfu[1]) mfUrl = sanitizeBaseUrl(fromB64UrlSafe(mfu[1]));
        if (mfp && mfp[1]) mfPsw = fromB64UrlSafe(mfp[1]);
        const dyn = {
            ...manifest,
            behaviorHints: { ...(manifest as any).behaviorHints, epgProvider: countries.some(c => epgOn(c.id)) },
            catalogs: [
                // TV catalogs for Discovery
                ...countries.map(c => {
                    const opts = categoriesOptionsForCountry(c.id);
                    const extra: any[] = [
                        ...(epgOn(c.id) ? [{ name: 'date', isRequired: false }] : []),
                        { name: 'skip', isRequired: false }
                    ];
                    if (opts.length) extra.push({ name: 'genre', options: opts, isRequired: false } as any);
                    return { id: buildTvCatalogId(c.id, showHomeCatalog), type: 'tv' as const, name: `TvVoo • ${c.name}`, extra };
                }),
                // TV Search catalogs (search only)
                ...countries.map(c => ({
                    id: `vavoo_search_${c.id}`,
                    type: 'tv' as const,
                    name: `🔎 ${c.name}`,
                    extra: [{ name: 'search', isRequired: true }]
                }))
            ],
        } as Manifest & { behaviorHints?: any };
        if (mfUrl && mfPsw) (dyn as any).behaviorHints = { ...(dyn as any).behaviorHints, proxy: { url: mfUrl, psw: mfPsw } };
        res.end(JSON.stringify(dyn));
    } catch (e) {
        res.status(500).json({ err: 'bad-config' });
    }
});

// Also support '/configure/:cfg/manifest.json' by delegating to the same logic
app.get(['/configure/:cfg/free/manifest.json', '/configure/:cfg/manifest.json'], (req: Request, res: Response, next: NextFunction) => {
    // Re-route to '/:cfg/manifest.json'
    const freeSuffix = req.url.includes('/free/') ? '/free' : '';
    (req as any).url = `/${encodeURIComponent(String(req.params.cfg || ''))}${freeSuffix}/manifest.json`;
    next();
});
app.get(['/:cfg/free/manifest.json', '/:cfg/manifest.json'], (req: Request, res: Response) => {
    try {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        const raw = String(req.params.cfg || '');
        const parts = raw.split('&').filter(Boolean);
        const cfg: Record<string, string> = {};
        for (const p of parts) {
            const [k, v] = p.split('=');
            if (!k) continue;
            cfg[decodeURIComponent(k)] = decodeURIComponent(v || '');
        }
        const showHomeCatalog = isTruthyToggle(cfg.homeCatalog) || isTruthyToggle(cfg.home) || isTruthyToggle(cfg.hc);
        const include = cfg.include ? cfg.include.split(',').map(s => s.trim()) : null;
        const exclude = cfg.exclude ? cfg.exclude.split(',').map(s => s.trim()) : [];
        const countries = SUPPORTED_COUNTRIES.filter(c => (include ? include.includes(c.id) : true) && !exclude.includes(c.id));
        const dyn = {
            ...manifest,
            behaviorHints: { ...(manifest as any).behaviorHints, epgProvider: countries.some(c => epgOn(c.id)) },
            catalogs: [
                // TV catalogs for Discovery
                ...countries.map(c => {
                    const opts = categoriesOptionsForCountry(c.id);
                    const extra: any[] = [
                        { name: 'search', isRequired: false },
                        { name: 'skip', isRequired: false },
                        ...(epgOn(c.id) ? [{ name: 'date', isRequired: false }] : [])
                    ];
                    if (opts.length) extra.push({ name: 'genre', options: opts, isRequired: false } as any);
                    return { id: buildTvCatalogId(c.id, showHomeCatalog), type: 'tv' as const, name: `Vavoo TV • ${c.name}`, extra };
                }),
                // TV Search catalogs (search only)
                ...countries.map(c => ({
                    id: `vavoo_search_${c.id}`,
                    type: 'tv' as const,
                    name: `🔎  ${c.name}`,
                    extra: [{ name: 'search', isRequired: true }]
                }))
            ],
        } as Manifest;
        res.end(JSON.stringify(dyn));
    } catch (e) {
        res.status(500).json({ err: 'bad-config' });
    }
});
// Query-based: /manifest.json?include=it,uk&exclude=de
app.get(['/free/manifest.json', '/manifest.json'], (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    // include=it,uk or exclude=de,fr
    const showHomeCatalog = isTruthyToggle(req.query.homeCatalog) || isTruthyToggle(req.query.home) || isTruthyToggle(req.query.hc);
    const include = typeof req.query.include === 'string' ? String(req.query.include).split(',').map(s => s.trim()) : null;
    const exclude = typeof req.query.exclude === 'string' ? String(req.query.exclude).split(',').map(s => s.trim()) : [];
    const countries = SUPPORTED_COUNTRIES.filter(c => (include ? include.includes(c.id) : true) && !exclude.includes(c.id));
    const dyn = {
        ...manifest,
        behaviorHints: { ...(manifest as any).behaviorHints, epgProvider: countries.some(c => epgOn(c.id)) },
        catalogs: [
            // TV catalogs for Discovery
            ...countries.map(c => {
                const opts = categoriesOptionsForCountry(c.id);
                const extra: any[] = [
                    { name: 'search', isRequired: false },
                    { name: 'skip', isRequired: false },
                    ...(epgOn(c.id) ? [{ name: 'date', isRequired: false }] : [])
                ];
                if (opts.length) extra.push({ name: 'genre', options: opts, isRequired: false } as any);
                return { id: buildTvCatalogId(c.id, showHomeCatalog), type: 'tv' as const, name: `Vavoo TV • ${c.name}`, extra };
            }),
            // TV Search catalogs (search only)
            ...countries.map(c => ({
                id: `vavoo_search_${c.id}`,
                type: 'tv' as const,
                name: `🔎 ${c.name}`,
                extra: [{ name: 'search', isRequired: true }]
            }))
        ],
    } as Manifest;
    res.end(JSON.stringify(dyn));
});
app.use('/catalog', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/stream', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
// Prefixed routes (path-based config)
app.use('/:cfg/catalog', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/:cfg/stream', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/cfg-:cfg/catalog', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/cfg-:cfg/stream', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
// Explicit meta handlers to ensure CORS/Cache correctness
app.use('/meta', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/:cfg/meta', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/cfg-:cfg/meta', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    next();
});
// Capture client IP for subsequent SDK stream handler (helps when req passed to handler lacks proxy info)
app.use((req: Request, _res: Response, next: NextFunction) => {
    try {
        if (req.method === 'GET' && /\/stream\//.test(req.url)) {
            const ip = getClientIpFromReq(req as any);
            // Extract id tail from URL, e.g., /stream/tv/<id>.json or /cfg-xxx/stream/tv/<id>.json
            const m = req.url.match(/\/stream\/tv\/([^/?#]+)\.json/i);
            const rawId = m ? decodeURIComponent(m[1]) : null;
            const cleanId = rawId ? rawId.replace(/:epg:.*$/, '') : null;
            if (ip && rawId) {
                lastIpByStreamId.set(rawId, { ip, ts: Date.now() });
                if (cleanId && cleanId !== rawId) lastIpByStreamId.set(cleanId, { ip, ts: Date.now() });
            }
            // Capture cfg segment and MediaFlow cfg (mfu/mfp) if present in cfg path for this stream id
            if (rawId) {
                try {
                    const cm = req.url.match(/\/cfg-([^/]+)/i);
                    const cfgSeg = cm?.[1] || '';
                    if (cfgSeg) {
                        lastCfgByStreamId.set(rawId, { cfg: cfgSeg, ts: Date.now() });
                        if (cleanId && cleanId !== rawId) lastCfgByStreamId.set(cleanId, { cfg: cfgSeg, ts: Date.now() });
                    }
                    const mfu = cfgSeg.match(/(?:^|-)mfu_([A-Za-z0-9_-]+?)(?=-mfp_|$)/);
                    const mfp = cfgSeg.match(/(?:^|-)mfp_([A-Za-z0-9_-]+?)(?=$)/);
                    const mfUrl = mfu && mfu[1] ? sanitizeBaseUrl(fromB64UrlSafe(mfu[1])) : '';
                    const mfPsw = mfp && mfp[1] ? fromB64UrlSafe(mfp[1]) : '';
                    if (mfUrl && mfPsw) {
                        lastMfByStreamId.set(rawId, { url: mfUrl, psw: mfPsw, ts: Date.now() });
                        if (cleanId && cleanId !== rawId) lastMfByStreamId.set(cleanId, { url: mfUrl, psw: mfPsw, ts: Date.now() });
                    }
                } catch { }
            }
        }
    } catch { }
    next();
});


app.get('/', (_req: Request, res: Response) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    try {
        const filePath = path.join(__dirname, 'landing.html');
        const html = fs.readFileSync(filePath, 'utf8');
        res.send(html);
    } catch {
        res.send('<h1>VAVOO Clean</h1><p>Manifest: /manifest.json</p>');
    }
});
// Stremio configuration gear should open a configure page; serve the same landing UI
app.get('/configure', (req: Request, res: Response) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    try {
        const filePath = path.join(__dirname, 'landing.html');
        const html = fs.readFileSync(filePath, 'utf8');
        res.send(html);
    } catch {
        res.send('<h1>VAVOO Clean</h1><p>Manifest: /manifest.json</p>');
    }
});
// Compatibility: support '/configure/:cfg' and '/:cfg/configure' styles by redirecting to query-based configure
app.get('/configure/:cfg', (req: Request, res: Response) => {
    try {
        const cfg = String(req.params.cfg || '');
        // Pass through as '?cfg=...'
        return res.redirect(`/configure?cfg=${encodeURIComponent(cfg)}`);
    } catch {
        return res.redirect('/configure');
    }
});
app.get('/:cfg/configure', (req: Request, res: Response) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    try {
        const cfg = String(req.params.cfg || '');
        // Redirect to the canonical configure with query so landing can read it (future use)
        return res.redirect(`/configure?cfg=${encodeURIComponent(cfg)}`);
    } catch {
        res.redirect('/configure');
    }
});
app.get('/cfg-:cfg/configure', (_req: Request, res: Response) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    try {
        const filePath = path.join(__dirname, 'landing.html');
        const html = fs.readFileSync(filePath, 'utf8');
        res.send(html);
    } catch {
        res.send('<h1>VAVOO Clean</h1><p>Manifest: /manifest.json</p>');
    }
});
// Serve fallback poster/logo if present in dist
app.get('/tvvoo.png', (_req: Request, res: Response) => {
    const candidates = [
        path.join(__dirname, 'tvvoo.png'),
        path.resolve(__dirname, '../public/tvvoo.png'),
    ];
    for (const p of candidates) {
        try {
            if (fs.existsSync(p)) {
                const bin = fs.readFileSync(p);
                res.setHeader('Content-Type', 'image/png');
                return res.send(bin);
            }
        } catch { }
    }
    res.status(404).end();
});
// Simple health check endpoint
app.get('/health', (_req: Request, res: Response) => {
    res.status(200).send('ok');
});
// Debug endpoint to inspect detected client IP and proxy headers
app.get('/debug/ip', (req: Request, res: Response) => {
    const ip = getClientIpFromReq(req as any);
    res.json({
        detectedIp: ip,
        trustProxy: (app.get('trust proxy') ? true : false),
        headers: {
            'x-forwarded-for': req.headers['x-forwarded-for'],
            'x-real-ip': req.headers['x-real-ip'],
            'cf-connecting-ip': (req.headers as any)['cf-connecting-ip'],
            'true-client-ip': (req.headers as any)['true-client-ip'],
            'fly-client-ip': (req.headers as any)['fly-client-ip'],
            'fastly-client-ip': (req.headers as any)['fastly-client-ip'],
            'x-forwarded': req.headers['x-forwarded'],
            forwarded: req.headers['forwarded']
        },
        reqIp: (req as any).ip,
        remoteAddress: (req.socket as any)?.remoteAddress
    });
});
// Proxy status (sanitized)
app.get('/debug/proxy', (_req: Request, res: Response) => {
    const cfg = getProxyConfig();
    if (!cfg) return res.json({ enabled: false });
    const { enabled, baseUrl, path: p, dataParam, passwordParam } = cfg;
    res.json({ enabled, baseUrl, path: p, dataParam, passwordParam });
});
// Debug endpoint to manually test resolve without Stremio
app.get('/debug/resolve', async (req: Request, res: Response) => {
    try {
        const name = String(req.query.name || '');
        const url = String(req.query.url || '');
        const ipOverride = req.query.ip ? String(req.query.ip) : null;
        const clientIp = ipOverride || getClientIpFromReq(req);
        vdbg('DEBUG RESOLVE', { name, url, clientIp });
        const sig = await getVavooSignature(clientIp);
        if (!sig) return res.status(502).json({ error: 'no-signature' });
        const resolved = await resolveVavooPlay(url, sig);
        if (!resolved) return res.status(404).json({ error: 'not-resolved' });
        const hdrs = { 'User-Agent': VAVOO_API_UA, 'Referer': 'https://vavoo.to/', 'Origin': 'https://vavoo.to' } as Record<string, string>;
        return res.json({ name, url, clientIp, resolved, headers: hdrs });
    } catch (e: any) {
        console.error('DEBUG RESOLVE error:', e?.message || e);
        return res.status(500).json({ error: 'debug-failed' });
    }
});
// Cache status endpoint (not listing full data)
app.get('/cache/status', (_req: Request, res: Response) => {
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(currentCache.countries)) {
        counts[k] = Array.isArray(v) ? v.length : 0;
    }
    res.json({ updatedAt: currentCache.updatedAt, countries: Object.keys(currentCache.countries), counts });
});
app.get('/cache/reload', async (_req: Request, res: Response) => {
    try {
        refreshDailyCache().catch(() => {});
        res.json({ ok: true, message: 'Refresh triggered' });
    } catch (e: any) {
        res.status(500).json({ error: e?.message });
    }
});
// EPG status and lookup endpoints
app.get('/epg/status', (_req: Request, res: Response) => {
    try {
        const idx = epg.getIndex();
        res.json({ updatedAt: idx.updatedAt, channels: Object.keys(idx.byChannel).length });
    } catch {
        res.json({ updatedAt: 0, channels: 0 });
    }
});
app.get('/epg/lookup', (req: Request, res: Response) => {
    try {
        const name = String(req.query.name || '');
        const idx = epg.getIndex();
        const key = normalizeChannelName(name);
        const candidates = idx.nameToIds?.[key] || [];
        const result = candidates.map((id: string) => ({ id, now: idx.nowNext?.[id]?.now || null, next: idx.nowNext?.[id]?.next || null }));
        res.json({ name, key, candidates: result });
    } catch (e) {
        res.status(500).json({ error: 'lookup-failed' });
    }
});
// Debug HTTP request logger (helps confirm if Stremio is hitting /stream)
app.use((req: Request, _res: Response, next: NextFunction) => {
    if (process.env.VAVOO_DEBUG !== '0') {
        try { console.log('[VAVOO] HTTP', req.method, req.url); } catch { }
    }
    next();
});
// Donation API, stats, PayPal QR & /donation.html
registerDonationRoutes(app);

// Strip /free segment before Stremio SDK router so /free/stream/... works like ToastFlix
const stripFreeMiddleware = (req: Request, _res: Response, next: NextFunction) => {
    const cleanPath = (req.url || '').split('?')[0];
    if (/(?:^|\/)free(?:\/|$)/i.test(cleanPath)) {
        req.url = req.url.replace(/\/free(?=\/|$)/i, '') || '/';
        (req as any)._parsedUrl = undefined;
    }
    next();
};

// Mount router at root and under the path-based config prefix so Stremio follows the same base
app.use(stripFreeMiddleware, router);
app.use('/:cfg', stripFreeMiddleware, router);
app.use('/cfg-:cfg', stripFreeMiddleware, router);

// Global error handler to ensure CORS headers are always present even on crash
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[VAVOO] Express error:', err);
    if (!res.headersSent) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        const msg = String(err instanceof Error ? err.message : err);
        res.status(500).json({ error: 'internal-error', details: msg });
    }
});

const port = Number(process.env.PORT || 7019);
// Initialize cache from disk, then schedule a daily refresh at 02:00 Europe/Rome
currentCache = readCacheFromDisk();
if (currentCache.updatedAt) {
    vdbg('Cache loaded from disk at', new Date(currentCache.updatedAt).toISOString());
}
logosMap = readLogosFromDisk();
if (Object.keys(logosMap).length) {
    vdbg('Logos map loaded with', Object.keys(logosMap).length, 'entries');
}
categoriesMap = readCategoriesFromDisk();
if (Object.keys(categoriesMap).length) {
    vdbg('Categories map loaded with', Object.keys(categoriesMap).length, 'entries');
}
italyCoverPortraitMap = readItalyCoverMapFromDisk(ITALY_COVER_PORTRAIT_FILE);
if (Object.keys(italyCoverPortraitMap).length) {
    vdbg('Italy portrait cover map loaded with', Object.keys(italyCoverPortraitMap).length, 'entries');
}
italyCoverLandscapeMap = readItalyCoverMapFromDisk(ITALY_COVER_LANDSCAPE_FILE);
if (Object.keys(italyCoverLandscapeMap).length) {
    vdbg('Italy landscape cover map loaded with', Object.keys(italyCoverLandscapeMap).length, 'entries');
}
// Load static non-Italy channels list (logos & categories)
loadStaticChannels();

// Normalize Italy logos/categories keys at startup to drop only parenthetical variants
try {
    let migrated = 0;
    const fixKey = (k: string) => k.replace(/^it:(.*)$/i, (_m, name) => `it:${cleanupChannelName(String(name))}`);
    // logosMap
    const newLogos: Record<string, string> = {};
    for (const [k, v] of Object.entries(logosMap)) {
        const nk = fixKey(k);
        if (nk !== k) migrated++;
        if (!newLogos[nk]) newLogos[nk] = v as string;
    }
    logosMap = newLogos;
    // categoriesMap
    const newCats: Record<string, string> = {};
    for (const [k, v] of Object.entries(categoriesMap)) {
        const nk = fixKey(k);
        if (nk !== k) migrated++;
        if (!newCats[nk]) newCats[nk] = v as string;
    }
    categoriesMap = newCats;
    if (migrated > 0) {
        try { fs.writeFileSync(LOGOS_FILE, JSON.stringify(logosMap, null, 2), 'utf8'); } catch { }
        try { fs.writeFileSync(CATEGORIES_FILE, JSON.stringify(categoriesMap, null, 2), 'utf8'); } catch { }
        vdbg('Normalized Italy logos/categories keys:', migrated);
    }
} catch { }

// One-time migration: normalize Italy keys by removing trailing numbering so matching works (e.g., "italia 1 (1)" -> "italia 1")
try {
    let changed = 0;
    const normalizeKey = (k: string) => {
        if (!k.startsWith('it:')) return k;
        const rhs = k.slice(3);
        const norm = cleanupChannelName(rhs).toLowerCase();
        return `it:${norm}`;
    };
    const newLogos: Record<string, string> = {};
    for (const [k, v] of Object.entries(logosMap)) {
        const nk = normalizeKey(k);
        if (!newLogos[nk]) newLogos[nk] = v; // prefer first
        if (nk !== k) changed++;
    }
    const newCats: Record<string, string> = {};
    for (const [k, v] of Object.entries(categoriesMap)) {
        const nk = normalizeKey(k);
        if (!newCats[nk]) newCats[nk] = v;
        if (nk !== k) changed++;
    }
    if (changed) {
        logosMap = newLogos;
        categoriesMap = newCats;
        try { fs.writeFileSync(LOGOS_FILE, JSON.stringify(logosMap, null, 2), 'utf8'); } catch { }
        try { fs.writeFileSync(CATEGORIES_FILE, JSON.stringify(categoriesMap, null, 2), 'utf8'); } catch { }
        vdbg('Migrated Italy logos/categories keys to normalized form', { changed });
    }
} catch { }

// Normalize Italy cover map keys so variant suffixes reuse the same artwork.
try {
    const normalizeItalyMap = (map: Record<string, string>) => {
        let changed = 0;
        const next: Record<string, string> = {};
        for (const [key, value] of Object.entries(map)) {
            const normalized = key.startsWith('it:') ? `it:${cleanupChannelName(key.slice(3)).toLowerCase()}` : key;
            if (!next[normalized]) next[normalized] = value;
            if (normalized !== key) changed++;
        }
        return { changed, map: next };
    };
    const portrait = normalizeItalyMap(italyCoverPortraitMap);
    const landscape = normalizeItalyMap(italyCoverLandscapeMap);
    italyCoverPortraitMap = portrait.map;
    italyCoverLandscapeMap = landscape.map;
    if (portrait.changed > 0) writeMapToDisk(ITALY_COVER_PORTRAIT_FILE, italyCoverPortraitMap);
    if (landscape.changed > 0) writeMapToDisk(ITALY_COVER_LANDSCAPE_FILE, italyCoverLandscapeMap);
} catch { }

// If Italy categories or covers are missing at boot, trigger a one-off background update from M3U
try {
    const hasItalyCats = Object.keys(categoriesMap).some(k => k.startsWith('it:'));
    const hasItalyPortrait = Object.keys(italyCoverPortraitMap).some(k => k.startsWith('it:'));
    const hasItalyLandscape = Object.keys(italyCoverLandscapeMap).some(k => k.startsWith('it:'));
    if (!hasItalyCats || !hasItalyPortrait || !hasItalyLandscape) {
        vdbg('Italy artwork metadata missing at startup; updating from M3U…');
        (async () => { try { await updateLogosFromM3U(); vdbg('Italy categories populated at startup'); } catch { } })();
    }
} catch { }
let refreshing = false;
async function updateLogosFromM3U(): Promise<number> {
    // Italy logos/categories/covers source, bundled in the repo (src/channels/lista-it.m3u)
    const ITALY_M3U_CANDIDATES = [
        path.join(__dirname, 'lista-it.m3u'),
        path.resolve(__dirname, '../src/channels/lista-it.m3u'),
    ];
    try {
        const m3uPath = ITALY_M3U_CANDIDATES.find(p => fs.existsSync(p));
        if (!m3uPath) { console.error('Italy M3U (lista-it.m3u) not found'); return 0; }
        const text = fs.readFileSync(m3uPath, 'utf8');
        lastM3UUpdate = Date.now();
        const lines = text.split(/\r?\n/);
        let added = 0;
        let catsAdded = 0;
        let portraitAdded = 0;
        let landscapeAdded = 0;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (!line.startsWith('#EXTINF')) continue;
            // Extract tags and channel name
            const logoMatch = line.match(/tvg-logo=\"([^\"]+)\"/);
            const coverPortraitMatch = line.match(/tvg-cover-portrait=\"([^\"]+)\"/);
            const coverLandscapeMatch = line.match(/tvg-cover-landscape=\"([^\"]+)\"/);
            const idMatch = line.match(/tvg-id=\"([^\"]+)\"/);
            const groupMatch = line.match(/group-title=\"([^\"]+)\"/);
            const commaIdx = line.indexOf(',');
            const rawName = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
            const nextLine = lines[i + 1] || '';
            const urlLine = nextLine.startsWith('#') ? '' : nextLine.trim();
            const idStr = idMatch?.[1] || '';
            // Build cleaned key for logos/categories
            const clean = cleanupChannelName(rawName).toLowerCase();
            const logoUrl = logoMatch?.[1];
            if (clean && logoUrl) {
                const key = `it:${clean}`;
                if (!logosMap[key]) { logosMap[key] = logoUrl; added++; }
            }
            const portraitUrl = coverPortraitMatch?.[1];
            if (clean && portraitUrl) {
                const key = `it:${clean}`;
                if (!italyCoverPortraitMap[key]) { italyCoverPortraitMap[key] = portraitUrl; portraitAdded++; }
            }
            const landscapeUrl = coverLandscapeMatch?.[1];
            if (clean && landscapeUrl) {
                const key = `it:${clean}`;
                if (!italyCoverLandscapeMap[key]) { italyCoverLandscapeMap[key] = landscapeUrl; landscapeAdded++; }
            }
            const group = groupMatch?.[1]?.trim();
            if (clean && group) {
                const k2 = `it:${clean}`;
                if (!categoriesMap[k2]) { categoriesMap[k2] = group; catsAdded++; }
            }
            // Capture precise overrides for ITALIA 1 entries when tvg-id matches and URL present
            if (/^italia\.1\.it$/i.test(idStr) && urlLine && /^https?:\/\//i.test(urlLine)) {
                // Preserve raw variant name like "ITALIA 1 (1)" exactly as in the M3U
                const nameExact = rawName.trim();
                itOverridesByUrl[urlLine] = { name: nameExact };
                // Ensure category reflects group from M3U (e.g., Mediaset) for Italia 1
                const keyCanon = 'it:italia 1';
                if (groupMatch?.[1]) {
                    categoriesMap[keyCanon] = String(groupMatch[1]);
                }
            }
        }
        if (added > 0) {
            try { fs.writeFileSync(LOGOS_FILE, JSON.stringify(logosMap, null, 2), 'utf8'); } catch { }
            vdbg('Logos map updated from M3U with', added, 'entries');
        }
        if (catsAdded > 0) {
            writeMapToDisk(CATEGORIES_FILE, categoriesMap);
            vdbg('Categories map updated from M3U with', catsAdded, 'entries');
        }
        if (portraitAdded > 0) {
            writeMapToDisk(ITALY_COVER_PORTRAIT_FILE, italyCoverPortraitMap);
            vdbg('Portrait cover map updated from M3U with', portraitAdded, 'entries');
        }
        if (landscapeAdded > 0) {
            writeMapToDisk(ITALY_COVER_LANDSCAPE_FILE, italyCoverLandscapeMap);
            vdbg('Landscape cover map updated from M3U with', landscapeAdded, 'entries');
        }
        if (added + catsAdded + portraitAdded + landscapeAdded > 0) {
            // Drop hints/metas resolved before these maps were populated
            resolvedHints['it'] = {};
            try { writeHints('it', {}); } catch { }
            if ((globalThis as any).__vavooMetasCache) delete (globalThis as any).__vavooMetasCache['it'];
        }
        return added;
    } catch (e) {
        console.error('Logos M3U update failed:', e);
        return 0;
    }
}

async function refreshDailyCache() {
    if (refreshing) return; // prevent overlap
    refreshing = true;
    try {
        vdbg('Refreshing daily Vavoo catalog cache…');
        let sig = await getVavooSignature(null);
        if (!sig) throw new Error('No signature');
        const countries: Record<string, any[]> = {};
        for (const c of SUPPORTED_COUNTRIES) {
            if (VAVOO_REFRESH_WHITELIST && !VAVOO_REFRESH_WHITELIST.has(c.id)) {
                if (currentCache.countries[c.id]?.length) countries[c.id] = currentCache.countries[c.id];
                continue;
            }
            try {
                // Try primary group, then a few fallbacks for regions that might have alternate group names
                const groupCandidates = [c.group, ...(c.id === 'nl' ? ['Netherlands', 'Holland'] : [])];
                let items: any[] | null = null;
                for (const g of groupCandidates) {
                    items = await vavooCatalog(g, sig);
                    if (items && items.length) break;
                }
                // retry with fresh signature if first attempt failed or was incomplete
                if (!items || items.length === 0) {
                    try {
                        const freshSig = await getVavooSignature(null);
                        if (freshSig) {
                            sig = freshSig;
                            items = await vavooCatalog(c.group, freshSig);
                        }
                    } catch { }
                }
                const slim = (items || []).map((it: any) => ({
                    name: cleanupChannelName(String(it?.name || 'Unknown')),
                    url: String((it && (it.url || it.play || it.href || it.link)) || ''),
                    // retain tiny fields if present (poster/image used as fallback only)
                    poster: it?.poster || it?.image || undefined,
                    description: undefined,
                }));
                const existingCount = currentCache.countries[c.id]?.length || 0;
                const isTruncated = c.id === 'it' && slim.length < 350 && existingCount >= 350;
                if (slim.length > 0 && !isTruncated) {
                    countries[c.id] = slim;
                    writeCountryCatalogToDisk(c.id, { updatedAt: Date.now(), items: slim });
                    if ((globalThis as any).__vavooMetasCache) {
                        delete (globalThis as any).__vavooMetasCache[c.id];
                    }
                    vdbg('Fetched', c.id, slim.length, 'items');
                } else if (currentCache.countries[c.id]?.length) {
                    countries[c.id] = currentCache.countries[c.id];
                    vdbg('Retained existing cache for', c.id, countries[c.id].length, 'items');
                } else {
                    countries[c.id] = [];
                }
            } catch (e) {
                console.error('Fetch error for', c.id, e);
                if (currentCache.countries[c.id]?.length) {
                    countries[c.id] = currentCache.countries[c.id];
                } else {
                    countries[c.id] = [];
                }
            }
            await sleep(500); // 500ms delay between countries to avoid Cloudflare rate limiting
        }
        const hasValidData = Object.values(countries).some(arr => arr.length > 0);
        if (hasValidData) {
            currentCache = { updatedAt: Date.now(), countries };
            writeCacheToDisk(currentCache);
            vdbg('Cache refresh complete at', new Date(currentCache.updatedAt).toISOString());
        }
        // After refreshing catalogs, enrich Italy logos/categories from M3U only (non-Italy uses static lists)
        await updateLogosFromM3U();
    } catch (e) {
        console.error('Cache refresh failed:', e);
    } finally {
        refreshing = false;
    }
}

// Refresh on startup unless explicitly disabled; keeps serving cached while updating
if (DO_BOOT_REFRESH) {
    refreshDailyCache().catch(() => { });
} else {
    vdbg('Boot refresh disabled via env (VAVOO_BOOT_REFRESH=0)');
}

// Schedule at 02:00 Europe/Rome daily (can be disabled)
if (DO_SCHEDULE_REFRESH) {
    cron.schedule('0 2 * * *', () => { refreshDailyCache().catch(() => { }); }, { timezone: 'Europe/Rome' });
} else {
    vdbg('Daily refresh schedule disabled via env (VAVOO_SCHEDULE_REFRESH=0)');
}

// Export for testing/embedding without starting the server
export { app, router, builder };

// Only start listening when executed directly (not when required as a module)
// This prevents EADDRINUSE when running `node -e "require('./dist/addon.js')"`
if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
    app.listen(port, '0.0.0.0', () => console.log(`VAVOO Clean addon on http://localhost:${port}/manifest.json`));
}
