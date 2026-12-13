import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import fetch from 'node-fetch';
import express, { Request, Response } from 'express';

type ExpressApp = ReturnType<typeof express>;

export interface DonationStats {
    goal: number;
    hide_threshold: number;
    current: number;
    percentage: number;
    currency: string;
    kofi_url: string;
    donation_url: string;
    qr_url: string;
}

interface StoredDonation {
    message_id: string;
    timestamp: string;
    amount: number;
    currency: string;
    from_name: string;
    is_subscription: boolean;
    created_at: number;
}

const DEFAULT_DONATION_URL = 'https://rb.gy/1ly9g3';
const DEFAULT_QR_URL = '/paypal-qr.png';
const UPSTREAM_CACHE_TTL_MS = 60_000;

let localCache: { month: string; stats: DonationStats } | null = null;
let upstreamCache: { fetchedAt: number; stats: DonationStats } | null = null;

function envStr(primary: string, legacy: string, fallback = ''): string {
    const val = (process.env[primary] ?? process.env[legacy] ?? fallback).trim();
    return val;
}

function envNum(primary: string, legacy: string, fallback: number): number {
    const raw = (process.env[primary] ?? process.env[legacy] ?? '').trim();
    const parsed = Number(raw);
    return Number.isFinite(parsed) && raw !== '' ? parsed : fallback;
}

function hasEnv(primary: string, legacy: string): boolean {
    return (process.env[primary] ?? process.env[legacy] ?? '').trim() !== '';
}

function getDonationsFilePath(): string {
    const custom = envStr('DONATION_DB_PATH', 'KOFI_DB_PATH');
    if (custom) return custom;
    const candidates = [
        path.join(__dirname, 'cache'),
        path.resolve(__dirname, '../cache'),
        path.resolve(__dirname, '../dist/cache'),
        path.resolve(__dirname, '../../cache'),
    ];
    const dir = candidates.find(d => fs.existsSync(d)) || candidates[0];
    try { fs.mkdirSync(dir, { recursive: true }); } catch { }
    return path.join(dir, 'donations.json');
}

function readLocalDonations(): StoredDonation[] {
    try {
        const file = getDonationsFilePath();
        if (!fs.existsSync(file)) return [];
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeLocalDonations(items: StoredDonation[]): void {
    try {
        const file = getDonationsFilePath();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(items, null, 2), 'utf8');
    } catch (e) {
        console.error('[Donation] Failed to save donations file:', e);
    }
}

function currentMonthKey(): string {
    try {
        return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 7);
    } catch {
        return new Date().toISOString().slice(0, 7);
    }
}

function getMonthlyLocalTotal(): number {
    const ym = currentMonthKey();
    const list = readLocalDonations();
    let total = 0;
    for (const d of list) {
        const tsMonth = typeof d.timestamp === 'string' ? d.timestamp.slice(0, 7) : '';
        const createdMonth = typeof d.created_at === 'number'
            ? new Date(d.created_at * 1000).toISOString().slice(0, 7)
            : '';
        if (tsMonth === ym || createdMonth === ym) {
            total += Number(d.amount) || 0;
        }
    }
    return total;
}

export function addDonation(entry: Omit<StoredDonation, 'created_at'>): void {
    const items = readLocalDonations();
    const msgId = entry.message_id || crypto.randomBytes(8).toString('hex');
    if (items.some(it => it.message_id === msgId)) return;
    items.push({
        ...entry,
        message_id: msgId,
        created_at: Math.floor(Date.now() / 1000),
    });
    writeLocalDonations(items);
    localCache = null;
}

function computeLocalStats(): DonationStats {
    const month = currentMonthKey();
    if (localCache && localCache.month === month) return localCache.stats;

    const rawGoal = envNum('DONATION_MONTHLY_GOAL', 'KOFI_MONTHLY_GOAL', 23);
    const goal = rawGoal > 0 ? rawGoal : 23;
    const hideThreshold = envNum('DONATION_HIDE_THRESHOLD', 'KOFI_HIDE_THRESHOLD', 22);
    const initial = envNum('DONATION_INITIAL_AMOUNT', 'KOFI_INITIAL_AMOUNT', 0);
    const donationUrl = envStr('DONATION_URL', 'KOFI_URL', DEFAULT_DONATION_URL) || DEFAULT_DONATION_URL;
    const qrUrl = envStr('DONATION_QR_URL', 'KOFI_QR_URL', DEFAULT_QR_URL) || DEFAULT_QR_URL;

    const current = Math.round((getMonthlyLocalTotal() + initial) * 100) / 100;
    const percentage = Math.round(Math.min(100, (current / goal) * 100) * 10) / 10;

    const stats: DonationStats = {
        goal,
        hide_threshold: hideThreshold,
        current,
        percentage,
        currency: 'EUR',
        kofi_url: donationUrl,
        donation_url: donationUrl,
        qr_url: qrUrl,
    };
    localCache = { month, stats };
    return stats;
}

export async function getDonationStats(): Promise<DonationStats> {
    const upstreamUrl = envStr('DONATION_STATS_UPSTREAM_URL', 'KOFI_STATS_UPSTREAM_URL');
    if (!upstreamUrl) {
        return computeLocalStats();
    }

    const now = Date.now();
    if (upstreamCache && (now - upstreamCache.fetchedAt) < UPSTREAM_CACHE_TTL_MS) {
        return upstreamCache.stats;
    }

    try {
        const res = await fetch(upstreamUrl, { timeout: 3000 } as any);
        if (res.ok) {
            const j: any = await res.json();
            if (j && typeof j === 'object' && typeof j.current === 'number') {
                const local = computeLocalStats();
                const goal = hasEnv('DONATION_MONTHLY_GOAL', 'KOFI_MONTHLY_GOAL')
                    ? local.goal
                    : (Number(j.goal) > 0 ? Number(j.goal) : local.goal);
                const hideThreshold = hasEnv('DONATION_HIDE_THRESHOLD', 'KOFI_HIDE_THRESHOLD')
                    ? local.hide_threshold
                    : (typeof j.hide_threshold === 'number' ? j.hide_threshold : local.hide_threshold);
                const current = Math.round(Number(j.current) * 100) / 100;
                const percentage = Math.round(Math.min(100, (current / goal) * 100) * 10) / 10;
                const donationUrl = envStr('DONATION_URL', 'KOFI_URL') || String(j.donation_url || j.kofi_url || local.donation_url);
                const qrUrl = envStr('DONATION_QR_URL', 'KOFI_QR_URL') || local.qr_url;
                const stats: DonationStats = {
                    goal,
                    hide_threshold: hideThreshold,
                    current,
                    percentage,
                    currency: String(j.currency || 'EUR'),
                    kofi_url: donationUrl,
                    donation_url: donationUrl,
                    qr_url: qrUrl,
                };
                upstreamCache = { fetchedAt: now, stats };
                return stats;
            }
        }
    } catch (e: any) {
        console.warn('[Donation] Upstream stats fetch failed:', e?.message || e);
    }

    return upstreamCache?.stats || computeLocalStats();
}

function fmtEurShort(val: number): string {
    const rounded = Math.round(Number(val) * 100) / 100;
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
    return rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export async function getDonationStream(
    hostUrl: string,
    opts?: { isFreeMode?: boolean; lang?: 'it' | 'en' }
): Promise<any | null> {
    if (opts?.isFreeMode) return null;
    try {
        const stats = await getDonationStats();
        if (stats.current >= stats.hide_threshold) return null;

        const goalVal = stats.goal > 0 ? stats.goal : 23;
        const progressStr = `${fmtEurShort(stats.current)}/${fmtEurShort(goalVal)}€`;
        const cleanHost = (hostUrl || '').replace(/\/+$/, '');
        const isEn = opts?.lang === 'en';
        const externalUrl = cleanHost
            ? `${cleanHost}/donation.html${isEn ? '?lang=en' : ''}`
            : stats.donation_url;

        return {
            name: isEn ? '⏳ DONATION' : '⏳ DONAZIONE',
            title: isEn
                ? `☕ Click here to support the servers (${progressStr} this month)`
                : `☕ Clicca qui per sostenere i server (${progressStr} questo mese)`,
            externalUrl,
            behaviorHints: { notWebReady: true },
        };
    } catch (e) {
        console.warn('[Donation] Failed to build donation stream:', e);
        return null;
    }
}

function noCacheHeaders(res: Response): void {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
}

function findPublicAsset(filename: string): string | null {
    const candidates = [
        path.join(__dirname, filename),
        path.join(__dirname, 'public', filename),
        path.resolve(__dirname, '../public', filename),
        path.resolve(__dirname, '../../public', filename),
        path.resolve(__dirname, '../src/public', filename),
        path.resolve(__dirname, '../../src/public', filename),
    ];
    return candidates.find(p => fs.existsSync(p)) || null;
}

export function registerDonationRoutes(app: ExpressApp): void {
    app.get(['/api/kofi-stats', '/api/donation-stats'], async (_req: Request, res: Response) => {
        noCacheHeaders(res);
        res.setHeader('Access-Control-Allow-Origin', '*');
        try {
            const stats = await getDonationStats();
            res.json(stats);
        } catch (e: any) {
            res.status(500).json({ error: e?.message || 'stats-failed' });
        }
    });

    app.post(
        ['/api/kofi-webhook', '/api/donation-webhook'],
        express.raw({ type: '*/*', limit: '256kb' }),
        (req: Request, res: Response) => {
            noCacheHeaders(res);
            try {
                let data: any = null;
                if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
                    if (typeof (req.body as any).data === 'string') {
                        try { data = JSON.parse((req.body as any).data); } catch { }
                    } else if ((req.body as any).data && typeof (req.body as any).data === 'object') {
                        data = (req.body as any).data;
                    } else {
                        data = req.body;
                    }
                } else {
                    const rawText = Buffer.isBuffer(req.body)
                        ? req.body.toString('utf8')
                        : String(req.body || '');

                    if (rawText.trim().startsWith('{')) {
                        try { data = JSON.parse(rawText); } catch { }
                    }
                    if (!data) {
                        const params = new URLSearchParams(rawText);
                        const dataStr = params.get('data');
                        if (dataStr) {
                            try { data = JSON.parse(dataStr); } catch { }
                        }
                    }
                }

                if (!data || typeof data !== 'object') {
                    return res.status(400).json({ error: 'Missing or invalid data payload' });
                }

                const expectedToken = envStr('DONATION_VERIFICATION_TOKEN', 'KOFI_VERIFICATION_TOKEN')
                    .replace(/^['"]|['"]$/g, '');
                const receivedToken = String(data.verification_token || '')
                    .trim()
                    .replace(/^['"]|['"]$/g, '');

                if (expectedToken && receivedToken !== expectedToken) {
                    return res.status(403).json({ error: 'Invalid verification token' });
                }

                const amount = Number(data.amount || 0);
                const currency = String(data.currency || 'EUR');
                const fromName = String(data.from_name || 'Supporter');
                const messageId = String(data.message_id || crypto.randomBytes(8).toString('hex'));
                const timestamp = String(data.timestamp || new Date().toISOString().slice(0, 19).replace('T', ' '));
                const isSub = Boolean(data.is_subscription_payment);

                addDonation({
                    message_id: messageId,
                    timestamp,
                    amount: Number.isFinite(amount) ? amount : 0,
                    currency,
                    from_name: fromName,
                    is_subscription: isSub,
                });

                upstreamCache = null;
                return res.json({ ok: true });
            } catch (e: any) {
                return res.status(500).json({ ok: false, error: e?.message || 'webhook-error' });
            }
        }
    );

    app.get('/donation.html', (_req: Request, res: Response) => {
        noCacheHeaders(res);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        const file = findPublicAsset('donation.html');
        if (!file) {
            return res.status(404).send('<h1>Donation page not found</h1>');
        }
        return res.send(fs.readFileSync(file, 'utf8'));
    });

    app.get(['/paypal-qr.png', '/donation-qr.png'], (_req: Request, res: Response) => {
        const localQr = findPublicAsset('paypal-qr.png');
        if (localQr) {
            res.setHeader('Content-Type', 'image/png');
            return res.sendFile(localQr);
        }
        const envQr = envStr('DONATION_QR_URL', 'KOFI_QR_URL', 'https://i.imgur.com/I0fQwCu.png');
        const target = /^https?:\/\//i.test(envQr) ? envQr : 'https://i.imgur.com/I0fQwCu.png';
        return res.redirect(302, target);
    });
}
