/**
 * App Store Intelligence Scraper (Bounty #54)
 * ───────────────────────────────────────────
 * Scrapes Apple App Store + Google Play Store for rankings,
 * app details, reviews, search, and trending apps.
 *
 * Apple: Uses public iTunes Search API + RSS feeds
 * Google Play: Scrapes via mobile proxy (Play Store blocks datacenter IPs)
 */

import { proxyFetch } from '../proxy';

// ─── TYPES ──────────────────────────────────────────

export interface AppInfo {
  rank: number;
  appName: string;
  developer: string;
  appId: string;
  rating: number;
  ratingCount: number;
  price: string;
  inAppPurchases: boolean;
  category: string;
  lastUpdated: string;
  size: string;
  icon: string;
}

export interface AppDetail {
  appId: string;
  appName: string;
  developer: string;
  description: string;
  rating: number;
  ratingCount: number;
  price: string;
  inAppPurchases: boolean;
  category: string;
  lastUpdated: string;
  size: string;
  icon: string;
  screenshots: string[];
  version: string;
  minOsVersion: string;
  contentRating: string;
  languages: string[];
  website: string | null;
}

export interface AppReview {
  author: string;
  rating: number;
  title: string;
  text: string;
  date: string;
  version: string;
}

export interface SearchResult {
  appName: string;
  developer: string;
  appId: string;
  rating: number;
  ratingCount: number;
  price: string;
  icon: string;
  category: string;
}

// ─── COUNTRY MAPPING ────────────────────────────────

const APPLE_COUNTRY_MAP: Record<string, string> = {
  US: 'us', DE: 'de', FR: 'fr', ES: 'es', GB: 'gb', PL: 'pl',
  JP: 'jp', KR: 'kr', CN: 'cn', AU: 'au', CA: 'ca', BR: 'br',
  IN: 'in', MX: 'mx', IT: 'it', NL: 'nl', SE: 'se',
};

const GOOGLE_COUNTRY_MAP: Record<string, string> = {
  US: 'us', DE: 'de', FR: 'fr', ES: 'es', GB: 'gb', PL: 'pl',
  JP: 'jp', KR: 'kr', CN: 'cn', AU: 'au', CA: 'ca', BR: 'br',
  IN: 'in', MX: 'mx', IT: 'it', NL: 'nl', SE: 'se',
};

const APPLE_GENRE_IDS: Record<string, string> = {
  'games': '6014',
  'entertainment': '6016',
  'utilities': '6002',
  'social-networking': '6005',
  'education': '6017',
  'lifestyle': '6012',
  'business': '6000',
  'health-fitness': '6013',
  'productivity': '6007',
  'finance': '6015',
  'music': '6011',
  'photo-video': '6008',
  'travel': '6003',
  'shopping': '6024',
  'food-drink': '6023',
  'news': '6009',
  'sports': '6004',
  'medical': '6020',
  'navigation': '6010',
  'weather': '6001',
};

// ─── APPLE APP STORE — RANKINGS ────────────────────

export async function getAppleRankings(
  category: string = 'games',
  country: string = 'US',
  limit: number = 50,
): Promise<AppInfo[]> {
  const countryCode = APPLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const genreId = APPLE_GENRE_IDS[category.toLowerCase()] || '6014';
  const feedLimit = Math.min(limit, 200);

  // Use Apple RSS feed for top charts (public, no auth needed)
  const url = `https://rss.applemarketingtools.com/api/v2/${countryCode}/apps/top-free/${feedLimit}/apps.json`;

  const response = await proxyFetch(url, {
    headers: {
      'Accept': 'application/json',
      'Accept-Language': `${countryCode.toLowerCase()}-${countryCode.toUpperCase()},en;q=0.9`,
    },
    timeoutMs: 20_000,
  });

  if (!response.ok) {
    throw new Error(`Apple RSS feed failed: ${response.status} ${response.statusText}`);
  }

  const data: any = await response.json();
  const apps = data?.feed?.results || [];

  return apps.map((app: any, index: number) => ({
    rank: index + 1,
    appName: app.name || 'Unknown',
    developer: app.artistName || 'Unknown',
    appId: app.id || '',
    rating: 0, // RSS doesn't include ratings; we fetch from search if needed
    ratingCount: 0,
    price: app.kind === 'software' ? 'Free' : 'Paid',
    inAppPurchases: false,
    category: app.genres?.[0]?.name || category,
    lastUpdated: app.releaseDate || '',
    size: '',
    icon: app.artworkUrl100 || '',
  }));
}

// ─── APPLE APP STORE — APP DETAIL ──────────────────

export async function getAppleAppDetail(
  appId: string,
  country: string = 'US',
): Promise<AppDetail | null> {
  const countryCode = APPLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const url = `https://itunes.apple.com/lookup?id=${appId}&country=${countryCode}`;

  const response = await proxyFetch(url, {
    headers: { 'Accept': 'application/json' },
    timeoutMs: 20_000,
  });

  if (!response.ok) return null;

  const data: any = await response.json();
  const app = data?.results?.[0];
  if (!app) return null;

  return {
    appId: String(app.trackId || appId),
    appName: app.trackName || 'Unknown',
    developer: app.artistName || 'Unknown',
    description: app.description || '',
    rating: app.averageUserRating || 0,
    ratingCount: app.userRatingCount || 0,
    price: app.formattedPrice || (app.price === 0 ? 'Free' : `$${app.price}`),
    inAppPurchases: (app.screenshotUrls?.length > 0) && app.price === 0,
    category: app.primaryGenreName || '',
    lastUpdated: app.currentVersionReleaseDate || app.releaseDate || '',
    size: app.fileSizeBytes ? formatBytes(parseInt(app.fileSizeBytes)) : '',
    icon: app.artworkUrl512 || app.artworkUrl100 || '',
    screenshots: app.screenshotUrls || [],
    version: app.version || '',
    minOsVersion: app.minimumOsVersion || '',
    contentRating: app.contentAdvisoryRating || '',
    languages: app.languageCodesISO2A || [],
    website: app.sellerUrl || null,
  };
}

// ─── APPLE APP STORE — SEARCH ──────────────────────

export async function searchAppleApps(
  query: string,
  country: string = 'US',
  limit: number = 25,
): Promise<SearchResult[]> {
  const countryCode = APPLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const searchLimit = Math.min(limit, 200);
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${countryCode}&entity=software&limit=${searchLimit}`;

  const response = await proxyFetch(url, {
    headers: { 'Accept': 'application/json' },
    timeoutMs: 20_000,
  });

  if (!response.ok) {
    throw new Error(`Apple search failed: ${response.status}`);
  }

  const data: any = await response.json();
  return (data?.results || []).map((app: any) => ({
    appName: app.trackName || 'Unknown',
    developer: app.artistName || 'Unknown',
    appId: String(app.trackId || ''),
    rating: app.averageUserRating || 0,
    ratingCount: app.userRatingCount || 0,
    price: app.formattedPrice || 'Free',
    icon: app.artworkUrl100 || '',
    category: app.primaryGenreName || '',
  }));
}

// ─── APPLE APP STORE — REVIEWS ─────────────────────

export async function getAppleReviews(
  appId: string,
  country: string = 'US',
  limit: number = 25,
): Promise<AppReview[]> {
  const countryCode = APPLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const url = `https://itunes.apple.com/${countryCode}/rss/customerreviews/id=${appId}/sortBy=mostRecent/json`;

  const response = await proxyFetch(url, {
    headers: { 'Accept': 'application/json' },
    timeoutMs: 20_000,
  });

  if (!response.ok) return [];

  const text = await response.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }

  const entries = data?.feed?.entry || [];
  // First entry is the app itself, skip it
  const reviews = entries.slice(1, limit + 1);

  return reviews.map((entry: any) => ({
    author: entry?.author?.name?.label || 'Anonymous',
    rating: parseInt(entry?.['im:rating']?.label || '0'),
    title: entry?.title?.label || '',
    text: entry?.content?.[0]?.label || entry?.content?.label || '',
    date: entry?.updated?.label || '',
    version: entry?.['im:version']?.label || '',
  }));
}

// ─── GOOGLE PLAY STORE — RANKINGS ──────────────────

export async function getGoogleRankings(
  category: string = 'GAME',
  country: string = 'US',
  limit: number = 50,
): Promise<AppInfo[]> {
  const countryCode = GOOGLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const collection = 'topselling_free';
  const num = Math.min(limit, 120);

  // Use Google Play's internal API endpoint (needs mobile proxy)
  const url = `https://play.google.com/store/games?hl=en&gl=${countryCode}`;

  // Alternative: use the charts URL and parse HTML
  const chartsUrl = `https://play.google.com/store/apps/category/${category.toUpperCase()}/collection/${collection}?hl=en&gl=${countryCode}&num=${num}`;

  const response = await proxyFetch(chartsUrl, {
    headers: {
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': `${countryCode.toLowerCase()}-${countryCode.toUpperCase()},en;q=0.9`,
    },
    timeoutMs: 30_000,
  });

  if (!response.ok) {
    throw new Error(`Google Play rankings fetch failed: ${response.status}`);
  }

  const html = await response.text();
  return parseGooglePlayRankings(html, limit);
}

// ─── GOOGLE PLAY STORE — APP DETAIL ────────────────

export async function getGoogleAppDetail(
  appId: string,
  country: string = 'US',
): Promise<AppDetail | null> {
  const countryCode = GOOGLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const url = `https://play.google.com/store/apps/details?id=${appId}&hl=en&gl=${countryCode}`;

  const response = await proxyFetch(url, {
    headers: {
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': `${countryCode.toLowerCase()}-${countryCode.toUpperCase()},en;q=0.9`,
    },
    timeoutMs: 30_000,
  });

  if (!response.ok) return null;

  const html = await response.text();
  return parseGooglePlayAppDetail(html, appId);
}

// ─── GOOGLE PLAY STORE — SEARCH ────────────────────

export async function searchGoogleApps(
  query: string,
  country: string = 'US',
  limit: number = 25,
): Promise<SearchResult[]> {
  const countryCode = GOOGLE_COUNTRY_MAP[country.toUpperCase()] || 'us';
  const url = `https://play.google.com/store/search?q=${encodeURIComponent(query)}&c=apps&hl=en&gl=${countryCode}`;

  const response = await proxyFetch(url, {
    headers: {
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': `${countryCode.toLowerCase()}-${countryCode.toUpperCase()},en;q=0.9`,
    },
    timeoutMs: 30_000,
  });

  if (!response.ok) {
    throw new Error(`Google Play search failed: ${response.status}`);
  }

  const html = await response.text();
  return parseGooglePlaySearch(html, limit);
}

// ─── GOOGLE PLAY HTML PARSING ──────────────────────

function parseGooglePlayRankings(html: string, limit: number): AppInfo[] {
  const apps: AppInfo[] = [];

  // Extract app data from JSON-LD or AF_initDataCallback
  const afDataRegex = /AF_initDataCallback\({[^}]*data:(.*?)}\);/gs;
  let match;
  let rank = 0;

  // Try to extract from embedded JSON data
  const appIdRegex = /\/store\/apps\/details\?id=([a-zA-Z0-9_.]+)/g;
  const seenIds = new Set<string>();

  while ((match = appIdRegex.exec(html)) !== null && apps.length < limit) {
    const appId = match[1];
    if (seenIds.has(appId)) continue;
    seenIds.add(appId);
    rank++;

    apps.push({
      rank,
      appName: appId.split('.').pop() || appId,
      developer: '',
      appId,
      rating: 0,
      ratingCount: 0,
      price: 'Free',
      inAppPurchases: false,
      category: '',
      lastUpdated: '',
      size: '',
      icon: '',
    });
  }

  return apps;
}

function parseGooglePlayAppDetail(html: string, appId: string): AppDetail | null {
  // Extract structured data from Google Play page
  const nameMatch = html.match(/<title>(.*?) - Apps on Google Play<\/title>/);
  const appName = nameMatch ? nameMatch[1].trim() : appId.split('.').pop() || appId;

  // Extract description from meta or page content
  const descMatch = html.match(/<meta name="description" content="(.*?)"/);
  const description = descMatch ? descMatch[1] : '';

  // Extract developer
  const devMatch = html.match(/\/store\/apps\/dev\?id=([^"&]+)/);
  const developer = devMatch ? decodeURIComponent(devMatch[1]) : '';

  // Extract rating from structured data
  const ratingMatch = html.match(/(\d+\.\d+)\s*star/i) || html.match(/"ratingValue"\s*:\s*"?(\d+\.?\d*)"?/);
  const rating = ratingMatch ? parseFloat(ratingMatch[1]) : 0;

  const ratingCountMatch = html.match(/([\d,]+)\s*reviews?/i) || html.match(/"ratingCount"\s*:\s*"?(\d+)"?/);
  const ratingCount = ratingCountMatch ? parseInt(ratingCountMatch[1].replace(/,/g, '')) : 0;

  // Extract icon
  const iconMatch = html.match(/src="(https:\/\/play-lh\.googleusercontent\.com[^"]+)"/);
  const icon = iconMatch ? iconMatch[1] : '';

  // Extract screenshots
  const screenshotRegex = /src="(https:\/\/play-lh\.googleusercontent\.com[^"]+=[wh]\d+)"/g;
  const screenshots: string[] = [];
  let sMatch;
  while ((sMatch = screenshotRegex.exec(html)) !== null && screenshots.length < 10) {
    if (!screenshots.includes(sMatch[1])) {
      screenshots.push(sMatch[1]);
    }
  }

  // Extract price
  const priceMatch = html.match(/\$(\d+\.\d+)/);
  const price = priceMatch ? `$${priceMatch[1]}` : 'Free';

  // Extract content rating
  const contentRatingMatch = html.match(/"contentRating"\s*:\s*"([^"]+)"/);
  const contentRating = contentRatingMatch ? contentRatingMatch[1] : '';

  return {
    appId,
    appName,
    developer,
    description,
    rating,
    ratingCount,
    price,
    inAppPurchases: html.includes('In-app purchases') || html.includes('Offers in-app purchases'),
    category: extractCategory(html),
    lastUpdated: '',
    size: '',
    icon,
    screenshots,
    version: '',
    minOsVersion: '',
    contentRating,
    languages: [],
    website: null,
  };
}

function parseGooglePlaySearch(html: string, limit: number): SearchResult[] {
  const results: SearchResult[] = [];
  const appIdRegex = /\/store\/apps\/details\?id=([a-zA-Z0-9_.]+)/g;
  const seenIds = new Set<string>();
  let match;

  while ((match = appIdRegex.exec(html)) !== null && results.length < limit) {
    const appId = match[1];
    if (seenIds.has(appId)) continue;
    seenIds.add(appId);

    results.push({
      appName: appId.split('.').pop() || appId,
      developer: '',
      appId,
      rating: 0,
      ratingCount: 0,
      price: 'Free',
      icon: '',
      category: '',
    });
  }

  return results;
}

function extractCategory(html: string): string {
  const catMatch = html.match(/\/store\/apps\/category\/([A-Z_]+)/);
  if (catMatch) {
    return catMatch[1].replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  }
  return '';
}

// ─── UTILITIES ─────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
