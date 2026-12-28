export const YOUTUBE_TV_URL = 'https://www.youtube.com/tv';

const MAX_URL_LENGTH = 8192;
const HTTPS_URL_RE = /^https:\/\/([^/?#]+)([/?#][\s\S]*)?$/i;
const BLOB_HTTPS_URL_RE = /^blob:(https:\/\/[\s\S]+)$/i;
const AUTHORITY_RE = /^([a-z0-9.-]+)(?::(\d+))?$/i;
const IPV4_RE = /^\d+(?:\.\d+){3}$/;
const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function hasUnsafeUrlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

export const ALLOWED_NAVIGATION_DOMAINS: readonly string[] = [
  'youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
  'google.com',
  'googlevideo.com',
  'ytimg.com',
  'gstatic.com',
  'ggpht.com',
  'googleusercontent.com',
  'googleapis.com',
  'gvt1.com',
  'gvt2.com',
  '1e100.net',
  'doubleclick.net',
];

export interface ParsedHttpsUrl {
  hostname: string;
  path: string;
}

export function matchesDomain(
  hostname: string,
  allowedDomains: readonly string[],
): boolean {
  const normalized = hostname.toLowerCase();
  return allowedDomains.some(
    domain => normalized === domain || normalized.endsWith(`.${domain}`),
  );
}

export function parseHttpsUrl(rawUrl: string): ParsedHttpsUrl | null {
  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length === 0 ||
    rawUrl.length > MAX_URL_LENGTH
  ) {
    return null;
  }

  // Reject control characters, whitespace, and backslashes (prevents URL authority confusion).
  if (hasUnsafeUrlChars(rawUrl)) {
    return null;
  }

  const urlMatch = HTTPS_URL_RE.exec(rawUrl);
  if (!urlMatch) {
    return null;
  }

  const authority = urlMatch[1];
  const path = urlMatch[2] || '/';

  // Reject embedded credentials (https://youtube.com@evil.example).
  if (authority.includes('@')) {
    return null;
  }

  const authMatch = AUTHORITY_RE.exec(authority);
  if (!authMatch) {
    return null;
  }

  const hostname = authMatch[1].toLowerCase();
  const port = authMatch[2];

  if (port !== undefined && port !== '443') {
    return null;
  }

  if (
    hostname.length === 0 ||
    hostname.length > 253 ||
    hostname.startsWith('.') ||
    hostname.endsWith('.') ||
    hostname.includes('..') ||
    IPV4_RE.test(hostname)
  ) {
    return null;
  }

  const labels = hostname.split('.');
  if (labels.length < 2 || !labels.every(label => HOST_LABEL_RE.test(label))) {
    return null;
  }

  return {hostname, path};
}

export function isAllowedNavigationUrl(rawUrl: string): boolean {
  if (rawUrl === 'about:blank') {
    return true;
  }

  // Allow MSE / Web Worker blob: URLs originating from an allowed HTTPS origin.
  const blobMatch =
    typeof rawUrl === 'string' ? BLOB_HTTPS_URL_RE.exec(rawUrl) : null;
  if (blobMatch) {
    const innerParsed = parseHttpsUrl(blobMatch[1]);
    return innerParsed
      ? matchesDomain(innerParsed.hostname, ALLOWED_NAVIGATION_DOMAINS)
      : false;
  }

  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed) {
    return false;
  }

  return matchesDomain(parsed.hostname, ALLOWED_NAVIGATION_DOMAINS);
}

export function isYouTubeInjectionTarget(rawUrl: string): boolean {
  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed) {
    return false;
  }

  if (parsed.hostname === 'accounts.youtube.com') {
    return false;
  }

  return matchesDomain(parsed.hostname, ['youtube.com']);
}

export function isPrimaryYouTubeUrl(rawUrl: string): boolean {
  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed) {
    return false;
  }

  return (
    parsed.hostname === 'youtube.com' || parsed.hostname === 'www.youtube.com'
  );
}
