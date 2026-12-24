/**
 * Access gate in Vercel Routing Middleware (ADR-0012).
 *
 * Runs before Vercel serves static files (including /assets/*.js, which bundle the
 * committed snapshot) and before the Nitro server function. A light barrier against
 * casual visits, spam, and search-engine indexing—not confidentiality, because the
 * repository is public.
 *
 * When ACCESS_PASSPHRASE is unset (local dev, unit tests), every request passes through.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { neutralColors } from './src/design/tokens.ts'

export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!robots\\.txt$).*)'],
}

export const ACCESS_COOKIE_NAME = 'rb_access'
export const ACCESS_COOKIE_MAX_AGE = 2_592_000 // 30 days in seconds
export const PASSPHRASE_HEADER = 'x-access-passphrase'

const ACCESS_PATH = '/_access'
const COOKIE_VERSION = 'v1'
const PASSPHRASE_COMPARE_PURPOSE = 'roster-builder:passphrase-compare:v1'
const COOKIE_SIGNING_PURPOSE = 'roster-builder:rb_access:v1'
const HMAC_BYTE_LENGTH = 32

const NEUTRAL = neutralColors()

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'X-Robots-Tag': 'noindex, nofollow',
}

export interface ClubFrame {
  name: string
  colors: {
    primary: string
    on_primary: string
    accent: string
  }
}

const DEFAULT_FRAME: ClubFrame = {
  name: 'Acquisition board',
  colors: {
    primary: NEUTRAL.foreground,
    on_primary: NEUTRAL.background,
    accent: NEUTRAL['muted-foreground'],
  },
}

const encoder = new TextEncoder()

let cachedClubFrame: ClubFrame | undefined | null = null

export function readClubFrame(filePath: string): ClubFrame | undefined {
  if (!existsSync(filePath)) return undefined
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<ClubFrame>
    if (
      typeof parsed.name === 'string' &&
      parsed.name.length > 0 &&
      parsed.colors &&
      typeof parsed.colors.primary === 'string' &&
      typeof parsed.colors.on_primary === 'string' &&
      typeof parsed.colors.accent === 'string'
    ) {
      return {
        name: parsed.name,
        colors: {
          primary: parsed.colors.primary,
          on_primary: parsed.colors.on_primary,
          accent: parsed.colors.accent,
        },
      }
    }
  } catch {
    return undefined
  }
  return undefined
}

function readDeploymentClubFrame(): ClubFrame | undefined {
  if (cachedClubFrame !== null) return cachedClubFrame
  cachedClubFrame = readClubFrame(fileURLToPath(new URL('./.tanstack/club-frame.json', import.meta.url)))
  return cachedClubFrame
}

export interface AccessGateOptions {
  passphrase: string | undefined
  now?: number
  club?: ClubFrame
}

export default async function middleware(request: Request): Promise<Response> {
  return handleAccessRequest(request, {
    passphrase: process.env.ACCESS_PASSPHRASE,
    club: readDeploymentClubFrame(),
  })
}

export async function handleAccessRequest(
  request: Request,
  options: AccessGateOptions,
): Promise<Response> {
  const passphrase = options.passphrase
  if (!passphrase) {
    return passThrough()
  }

  const url = new URL(request.url)
  if (url.pathname === '/robots.txt') {
    return passThrough()
  }

  const now = options.now ?? Date.now()
  const frame = options.club ?? DEFAULT_FRAME
  const headOnly = request.method === 'HEAD'

  // 1. Form submission: POST /_access
  if (url.pathname === ACCESS_PATH && request.method === 'POST') {
    return handleAccessPost(request, passphrase, now, frame)
  }

  // 2. One-click invite link: ?invite=<secret> (GET / HEAD only)
  if ((request.method === 'GET' || headOnly) && url.searchParams.has('invite')) {
    const invite = url.searchParams.get('invite') ?? ''
    const cleanTarget = stripInviteParam(url)
    if (await timingSafePassphraseEqual(invite, passphrase)) {
      const token = await signAccessToken(passphrase, now)
      return redirectWithCookie(cleanTarget, token, 302)
    }
    // An old invite link still opens for a visitor who already has access.
    if (await hasValidCookie(request, passphrase, now)) return redirect(cleanTarget)
    return unauthorizedResponse(cleanTarget, {
      plainText: false,
      headOnly,
      frame,
      errorMessage: 'That invite link is no longer valid. Enter the current passphrase to continue.',
    })
  }

  // 3. Automation header: x-access-passphrase (used by smoke tests)
  const headerPassphrase = request.headers.get(PASSPHRASE_HEADER)
  if (headerPassphrase !== null) {
    if (await timingSafePassphraseEqual(headerPassphrase, passphrase)) {
      return authenticatedResponse(url)
    }
    return unauthorizedResponse(safeNextPath(url.pathname + url.search), {
      plainText: isStaticAssetPath(url.pathname),
      headOnly,
      frame,
    })
  }

  // 4. Signed rb_access cookie
  if (await hasValidCookie(request, passphrase, now)) return authenticatedResponse(url)

  return unauthorizedResponse(safeNextPath(url.pathname + url.search), {
    plainText: isStaticAssetPath(url.pathname),
    headOnly,
    frame,
  })
}

/** Whether any rb_access cookie the request carries verifies. */
async function hasValidCookie(request: Request, passphrase: string, now: number): Promise<boolean> {
  for (const value of readCookies(request.headers.get('cookie'), ACCESS_COOKIE_NAME)) {
    if (await verifyAccessToken(value, passphrase, now)) return true
  }
  return false
}

function authenticatedResponse(url: URL): Response {
  return url.pathname === ACCESS_PATH ? redirect('/') : passThrough()
}

/** A redirect that sets no cookie, for a visitor who already has access. */
function redirect(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      ...SECURITY_HEADERS,
      Location: location,
      'Cache-Control': 'no-store',
    },
  })
}

async function handleAccessPost(
  request: Request,
  passphrase: string,
  now: number,
  frame: ClubFrame,
): Promise<Response> {
  let submitted = ''
  let rawNext = '/'

  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    try {
      const form = await request.formData()
      const p = form.get('passphrase')
      const n = form.get('next')
      submitted = typeof p === 'string' ? p : ''
      rawNext = typeof n === 'string' ? n : '/'
    } catch {
      submitted = ''
      rawNext = '/'
    }
  } else {
    try {
      const params = new URLSearchParams(await request.text())
      submitted = params.get('passphrase') ?? ''
      rawNext = params.get('next') ?? '/'
    } catch {
      submitted = ''
      rawNext = '/'
    }
  }

  const nextPath = safeNextPath(rawNext)
  if (await timingSafePassphraseEqual(submitted, passphrase)) {
    const token = await signAccessToken(passphrase, now)
    return redirectWithCookie(nextPath, token, 303)
  }

  return unauthorizedResponse(nextPath, {
    plainText: false,
    headOnly: false,
    frame,
    errorMessage: "That passphrase didn't match. Check it and try again.",
  })
}

function passThrough(): Response {
  return new Response(null, {
    status: 200,
    headers: { 'x-middleware-next': '1' },
  })
}

function redirectWithCookie(location: string, token: string, status: 302 | 303): Response {
  return new Response(null, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      Location: location,
      'Set-Cookie': formatAccessCookie(token),
      'Cache-Control': 'no-store',
    },
  })
}

function formatAccessCookie(token: string): string {
  return `${ACCESS_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ACCESS_COOKIE_MAX_AGE}`
}

interface UnauthorizedOptions {
  plainText: boolean
  headOnly: boolean
  frame: ClubFrame
  errorMessage?: string
}

function unauthorizedResponse(nextPath: string, options: UnauthorizedOptions): Response {
  const headers: Record<string, string> = {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store',
  }

  if (options.plainText) {
    return new Response(options.headOnly ? null : 'Unauthorized', {
      status: 401,
      headers: {
        ...headers,
        'Content-Type': 'text/plain; charset=utf-8',
      },
    })
  }

  return new Response(options.headOnly ? null : renderPromptHtml(nextPath, options.frame, options.errorMessage), {
    status: 401,
    headers: {
      ...headers,
      'Content-Type': 'text/html; charset=utf-8',
    },
  })
}

function isStaticAssetPath(pathname: string): boolean {
  return pathname.startsWith('/assets/') || pathname.startsWith('/fonts/')
}

function renderPromptHtml(nextPath: string, frame: ClubFrame, errorMessage?: string): string {
  const safeNext = escapeHtml(safeNextPath(nextPath))
  const safeName = escapeHtml(frame.name)
  const primary = sanitizeHexColor(frame.colors.primary, DEFAULT_FRAME.colors.primary)
  const onPrimary = sanitizeHexColor(frame.colors.on_primary, DEFAULT_FRAME.colors.on_primary)
  const accent = sanitizeHexColor(frame.colors.accent, DEFAULT_FRAME.colors.accent)
  const alert = errorMessage ? `<p class="alert" role="alert">${escapeHtml(errorMessage)}</p>` : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Access required · roster-builder</title>
<style>
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  line-height: 1.5;
  color: ${NEUTRAL.foreground};
  background: ${NEUTRAL.background};
}
header {
  background: ${primary};
  color: ${onPrimary};
  border-bottom: 4px solid ${accent};
  padding: 0.75rem 1.5rem;
}
header p {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
}
main {
  max-width: 28rem;
  margin: 3rem auto;
  padding: 0 1.25rem;
}
.card {
  background: ${NEUTRAL.muted};
  border: 1px solid ${NEUTRAL.border};
  border-radius: 0.375rem;
  padding: 1.5rem;
}
h1 {
  margin: 0 0 0.5rem;
  font-size: 1.5rem;
  font-weight: 800;
  line-height: 1.2;
}
.lead {
  margin: 0 0 1.25rem;
  color: ${NEUTRAL['muted-foreground']};
  font-size: 0.9375rem;
}
.alert {
  margin: 0 0 1rem;
  padding: 0.625rem 0.75rem;
  background: ${NEUTRAL.caution};
  color: ${NEUTRAL['caution-foreground']};
  border: 1px solid ${NEUTRAL['caution-foreground']};
  border-radius: 0.25rem;
  font-size: 0.875rem;
}
label {
  display: block;
  margin-bottom: 0.375rem;
  font-size: 0.875rem;
  font-weight: 600;
}
input[type="password"] {
  display: block;
  width: 100%;
  padding: 0.5rem 0.75rem;
  margin-bottom: 1rem;
  font: inherit;
  color: ${NEUTRAL.foreground};
  background: ${NEUTRAL.background};
  border: 1px solid ${NEUTRAL.input};
  border-radius: 0.25rem;
}
button {
  padding: 0.5rem 1rem;
  font: inherit;
  font-weight: 600;
  color: ${onPrimary};
  background: ${primary};
  border: 1px solid ${primary};
  border-radius: 0.25rem;
  cursor: pointer;
}
input:focus-visible, button:focus-visible {
  outline: 2px solid ${accent};
  outline-offset: 2px;
}
</style>
</head>
<body>
<header><p>${safeName}</p></header>
<main>
<div class="card">
<h1>Access required</h1>
<p class="lead">Enter the passphrase or open an invite link to view this board.</p>
${alert}
<form method="post" action="/_access">
<input type="hidden" name="next" value="${safeNext}">
<label for="passphrase">Passphrase</label>
<input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Continue</button>
</form>
</div>
</main>
</body>
</html>`
}

function sanitizeHexColor(value: string, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback
}

async function deriveHmacKey(passphrase: string, purpose: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest('SHA-256', encoder.encode(`${purpose}:${passphrase}`))
  return crypto.subtle.importKey('raw', keyMaterial, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

/**
 * Constant-time passphrase comparison via Web Crypto HMAC verification.
 * Both inputs are hashed to fixed-length 32-byte MACs and compared in native constant time,
 * without leaking the passphrase's length.
 */
async function timingSafePassphraseEqual(candidate: string, expected: string): Promise<boolean> {
  const key = await deriveHmacKey(expected, PASSPHRASE_COMPARE_PURPOSE)
  const expectedMac = await crypto.subtle.sign('HMAC', key, encoder.encode(expected))
  return crypto.subtle.verify('HMAC', key, expectedMac, encoder.encode(candidate))
}

export async function signAccessToken(passphrase: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + ACCESS_COOKIE_MAX_AGE
  const payload = `${COOKIE_VERSION}.${exp}`
  const key = await deriveHmacKey(passphrase, COOKIE_SIGNING_PURPOSE)
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload))
  return `${payload}.${base64UrlEncode(new Uint8Array(signature))}`
}

async function verifyAccessToken(
  token: string,
  passphrase: string,
  now = Date.now(),
): Promise<boolean> {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [version, expStr, sig] = parts as [string, string, string]
  if (version !== COOKIE_VERSION) return false
  if (!/^\d+$/.test(expStr)) return false

  const exp = Number(expStr)
  if (!Number.isSafeInteger(exp) || exp <= Math.floor(now / 1000)) return false

  const sigBytes = base64UrlDecode(sig)
  if (!sigBytes || sigBytes.byteLength !== HMAC_BYTE_LENGTH) return false

  const key = await deriveHmacKey(passphrase, COOKIE_SIGNING_PURPOSE)
  const sigBuffer = sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer
  return crypto.subtle.verify('HMAC', key, sigBuffer, encoder.encode(`${version}.${expStr}`))
}

function readCookies(cookieHeader: string | null, name: string): string[] {
  if (!cookieHeader) return []
  const values: string[] = []
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    if (trimmed.slice(0, eq).trim() === name) {
      values.push(trimmed.slice(eq + 1).trim())
    }
  }
  return values
}

function stripInviteParam(url: URL): string {
  const rawQuery = url.search.startsWith('?') ? url.search.slice(1) : ''
  const kept = rawQuery
    .split('&')
    .filter((pair) => {
      if (!pair) return false
      const eq = pair.indexOf('=')
      const rawKey = eq === -1 ? pair : pair.slice(0, eq)
      try {
        return decodeURIComponent(rawKey.replaceAll('+', ' ')) !== 'invite'
      } catch {
        return rawKey !== 'invite'
      }
    })
  const pathname = safeNextPath(url.pathname)
  return safeNextPath(kept.length > 0 ? `${pathname}?${kept.join('&')}` : pathname)
}

function safeNextPath(raw: string): string {
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || /[\x00-\x1f\x7f]/.test(raw)) {
    return '/'
  }
  try {
    const parsed = new URL(raw, 'https://example.invalid')
    // Parsing removes dot segments, so /.//evil.example comes out as //evil.example, which a
    // browser reads as another site.
    if (
      parsed.origin !== 'https://example.invalid' ||
      parsed.pathname.startsWith('//') ||
      parsed.pathname === ACCESS_PATH
    ) {
      return '/'
    }
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return '/'
  }
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function base64UrlDecode(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null
  const padded = input.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (input.length % 4)) % 4)
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    return null
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
