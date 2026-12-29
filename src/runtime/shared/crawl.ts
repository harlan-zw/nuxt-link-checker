import type { $Fetch } from 'ofetch'
import { $fetch } from 'ofetch'
import { foldWwwHost, isHttpOrProtocolRelativeLink, isNonFetchableLink, isRedirectStatus, prefixAppBase, resolveDocumentRelativeLink, resolveOwnSiteLink, stripAppBase } from './inspections/util.ts'

type MaybePromise<T> = T | Promise<T>

/** The first hop of a link that redirects. */
export interface LinkRedirect { status: number, location: string }

/** The final response of a link, after any redirects. `redirect` is the first hop when the link redirects. */
export interface LinkResponse { status: number, statusText: string, headers: Record<string, any>, redirect?: LinkRedirect }

const prerenderResponses: Record<string, MaybePromise<LinkResponse>> = {}
const fetchedResponses: Record<string, { key: string, baseURL?: string, response: MaybePromise<LinkResponse> }> = {}

const MockSuccessResponse = Promise.resolve({ status: 200, statusText: 'OK', headers: {} })
const MAX_REDIRECT_HOPS = 20
const REDIRECT_BASE_ORIGIN = 'http://link-checker.invalid'

/** `decodeURI` that returns the input when it holds a malformed escape such as `/50%off`. */
export function safeDecodeURI(path: string): string {
  try {
    return decodeURI(path)
  }
  catch {
    return path
  }
}

export interface GetLinkResponseOptions {
  link: string
  /** The path of the page the link is on. A document-relative link, such as `foo`, is fetched relative to it. */
  fromPath?: string
  /** Whether the page URL ends with a slash, which decides the directory a document-relative link resolves against. */
  trailingSlash?: boolean
  baseURL?: string
  /** App base URL (e.g. `/docs/`), used to map public own-site paths to unprefixed app route keys. */
  appBaseURL?: string
  /** Site URL used to detect absolute links targeting the site's own host and check them locally. */
  siteUrl?: string
  timeout?: number
  fetchRemoteUrls?: boolean
  fetch?: $Fetch
  /** Whether the public directory holds the resolved path. */
  isInStorage: (path: string) => boolean
}

function getPrerenderedResponse(appPath: string): MaybePromise<LinkResponse> | undefined {
  if (appPath in prerenderResponses)
    return prerenderResponses[appPath]
  // Nitro registers prerendered routes via safeDecodeURI(ctx.route), so match decoded non-double-escaped paths
  if (!appPath.includes('%25')) {
    const decoded = safeDecodeURI(appPath)
    if (decoded in prerenderResponses)
      return prerenderResponses[decoded]
  }
  return undefined
}

export async function getLinkResponse({ link, fromPath, trailingSlash, timeout, fetchRemoteUrls, baseURL, appBaseURL, siteUrl, fetch, isInStorage }: GetLinkResponseOptions): Promise<LinkResponse | null> {
  // a browser resolves a document-relative link against the page's public URL (including appBaseURL)
  if (fromPath !== undefined)
    link = resolveDocumentRelativeLink(link, prefixAppBase(fromPath, appBaseURL), trailingSlash)
  // if the link has an anchor on it, do the request without the anchor
  if (link.includes('#') && !link.startsWith('#'))
    link = link.split('#')[0]!
  // an anchor without an href or a non-fetchable scheme has nothing to fetch
  if (!link || isNonFetchableLink(link)) {
    return null
  }
  // resolve absolute links targeting the site's own host to their public path; gate all other external links
  const ownSitePath = resolveOwnSiteLink(link, siteUrl)
  if (ownSitePath === null && isHttpOrProtocolRelativeLink(link)) {
    const debugKey = safeEncodeURI(link)
    const fetchKey = `external:${fetchRemoteUrls ? 'remote' : 'mock'}:${debugKey}`
    if (fetchKey in fetchedResponses)
      return fetchedResponses[fetchKey]!.response
    const response = fetchRemoteUrls ? crawlFetch(link, { timeout, baseURL, fetch }) : MockSuccessResponse
    fetchedResponses[fetchKey] = { key: debugKey, response }
    return response
  }

  const publicPath = ownSitePath ?? link
  const debugKey = safeEncodeURI(publicPath)
  const followExternalRedirects = Boolean(fetchRemoteUrls)
  // include destination baseURL and redirect policy so live-site probes never poison local prerender probes
  const fetchKey = `local:${baseURL || ''}:${followExternalRedirects ? '1' : '0'}:${debugKey}`
  const appPath = stripAppBase(publicPath, appBaseURL)
  if (appPath !== null) {
    const prerendered = getPrerenderedResponse(appPath)
    if (prerendered)
      return prerendered
    if (fetchKey in fetchedResponses)
      return fetchedResponses[fetchKey]!.response
    if (isInStorage(safeDecodeURI(appPath))) {
      const response = Promise.resolve({ status: 200, statusText: 'OK', headers: { 'X-Nuxt-Prerendered': true } })
      fetchedResponses[fetchKey] = { key: debugKey, response }
      return response
    }
  }
  else if (fetchKey in fetchedResponses) {
    return fetchedResponses[fetchKey]!.response
  }
  const response = crawlFetch(publicPath, {
    timeout,
    baseURL,
    fetch,
    followExternalRedirects,
    siteUrl,
  })
  fetchedResponses[fetchKey] = { key: debugKey, baseURL, response }
  return response
}

export function setLinkResponse(link: string, response: Promise<LinkResponse>): void {
  prerenderResponses[link] = response
}

const SENSITIVE_DEBUG_HEADERS = new Set([
  'authorization',
  'cookie',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'www-authenticate',
  'x-api-key',
  'x-auth-token',
])

function redactResponseForDebug(response: LinkResponse): LinkResponse {
  if (!response.headers)
    return response
  const headers: Record<string, any> = {}
  for (const [name, value] of Object.entries(response.headers)) {
    if (!SENSITIVE_DEBUG_HEADERS.has(name.toLowerCase()))
      headers[name] = value
  }
  return { ...response, headers }
}

export async function getResolvedLinkResponses(appBaseURL?: string): Promise<Record<string, LinkResponse>> {
  // convert prerender route keys to public paths so outside-base fetches cannot overwrite them
  const data: Record<string, LinkResponse> = {}
  for (const link in prerenderResponses) {
    data[prefixAppBase(link, appBaseURL)] = redactResponseForDebug(await prerenderResponses[link]!)
  }
  const entries = Object.entries(fetchedResponses)
  const keyCounts = new Map<string, number>()
  for (const [, entry] of entries) {
    keyCounts.set(entry.key, (keyCounts.get(entry.key) || 0) + 1)
  }
  for (const [cacheKey, entry] of entries) {
    let debugKey = (keyCounts.get(entry.key) || 0) > 1 && entry.baseURL
      ? `${entry.baseURL.replace(/\/$/, '')}${entry.key.startsWith('/') ? '' : '/'}${entry.key}`
      : entry.key
    if (debugKey in data)
      debugKey = cacheKey
    data[debugKey] = redactResponseForDebug(await entry.response)
  }
  return data
}

/**
 * Status for a link the checker could not reach at all: DNS failure, refused connection, TLS error.
 */
export const UNREACHABLE_STATUS = 0

// servers that do not implement HEAD answer with one of these
const HEAD_NOT_SUPPORTED = new Set([405, 501])

function toHeaders(headers: unknown): Record<string, string> {
  if (!headers)
    return {}
  if (typeof (headers as Headers).entries === 'function')
    return Object.fromEntries(Array.from((headers as Headers).entries()))
  if (typeof headers === 'object')
    return { ...headers } as Record<string, string>
  return {}
}

// ofetch wraps undici's TypeError('fetch failed'), which wraps the cause: a system error with a code
// such as ECONNREFUSED, or a plain Error such as 'bad port'. Report the code, else the deepest message.
function describeNetworkError(error: any): string {
  let deepest: string | undefined
  for (let e = error?.cause; e; e = e.cause) {
    if (typeof e.code === 'string')
      return e.code
    if (typeof e.message === 'string' && e.message)
      deepest = e.message
  }
  return deepest || error?.message || 'Network Error'
}

const PERCENT_ENCODED_RE = /(%[0-9a-f]{2})/gi

/** Encode characters unsafe in a request URI without double-encoding existing percent-escapes such as `%26`. */
function safeEncodeURI(path: string): string {
  return path
    .split(PERCENT_ENCODED_RE)
    .map((part, i) => i % 2 === 1 ? part : encodeURI(part))
    .join('')
}

function getRedirectBaseOrigin(baseURL?: string): string {
  if (baseURL) {
    try {
      return new URL(baseURL).origin
    }
    catch {
      // fall back to synthetic origin when baseURL is relative or malformed
    }
  }
  return REDIRECT_BASE_ORIGIN
}

function normalizeRedirectVisitKey(path: string, baseURL?: string): string {
  const baseOrigin = getRedirectBaseOrigin(baseURL)
  try {
    const resolved = new URL(safeEncodeURI(path), baseOrigin)
    return `${resolved.origin}${resolved.pathname}${resolved.search}`
  }
  catch {
    return path
  }
}

function isLiveSiteProbe(baseURL?: string, siteUrl?: string): boolean {
  if (!baseURL || !siteUrl)
    return false
  try {
    const base = new URL(baseURL)
    const site = new URL(siteUrl)
    return foldWwwHost(base.host) === foldWwwHost(site.host)
  }
  catch {
    return false
  }
}

/**
 * Resolve the next redirect hop only if it stays local (relative, same origin as `baseURL`, or own-site host).
 * Returns `null` for external destinations and non-HTTP schemes so callers never make remote requests.
 */
function resolveSafeLocalRedirectTarget(
  hopLocation: string,
  currentPath: string,
  baseURL?: string,
  siteUrl?: string,
): string | null {
  const trimmed = hopLocation.trim()
  if (!trimmed)
    return null
  const baseOrigin = getRedirectBaseOrigin(baseURL)
  let currentUrl: URL
  try {
    currentUrl = new URL(safeEncodeURI(currentPath), baseOrigin)
  }
  catch {
    return null
  }
  const canFollowOwnSiteOrigin = isLiveSiteProbe(baseURL, siteUrl) || (!baseURL && currentUrl.origin !== REDIRECT_BASE_ORIGIN)
  if (isHttpOrProtocolRelativeLink(trimmed)) {
    const ownSitePath = resolveOwnSiteLink(trimmed, siteUrl)
    if (ownSitePath !== null) {
      if (canFollowOwnSiteOrigin) {
        try {
          const parsed = new URL(trimmed.startsWith('//') ? `${currentUrl.protocol}${trimmed}` : trimmed)
          // require host (including port) to match siteUrl so redirects to other ports on the same hostname are rejected
          const expectedHost = siteUrl ? new URL(siteUrl).host : currentUrl.host
          if (foldWwwHost(parsed.host) !== foldWwwHost(expectedHost))
            return null
          return `${parsed.origin}${parsed.pathname}${parsed.search}`
        }
        catch {
          return null
        }
      }
      // Local in-process or localhost probes cannot verify a same-path host/scheme canonical redirect; stop cleanly
      if (ownSitePath === `${currentUrl.pathname}${currentUrl.search}`)
        return null
      return ownSitePath
    }
    if (baseURL) {
      try {
        const base = new URL(baseURL)
        const target = new URL(trimmed.startsWith('//') ? `${base.protocol}${trimmed}` : trimmed)
        if (target.origin === base.origin)
          return `${target.pathname}${target.search}`
      }
      catch {
        return null
      }
    }
    return null
  }
  if (/^[a-z][a-z\d+\-.]*:/i.test(trimmed))
    return null
  try {
    const resolved = new URL(trimmed, currentUrl)
    if (resolved.origin !== currentUrl.origin)
      return null
    // Preserve origin once a live probe hops onto a canonical host (e.g. www.) that differs from baseURL
    return resolved.origin !== baseOrigin
      ? `${resolved.origin}${resolved.pathname}${resolved.search}`
      : `${resolved.pathname}${resolved.search}`
  }
  catch {
    return null
  }
}

export async function crawlFetch(
  link: string,
  options: { timeout?: number, baseURL?: string, fetch?: $Fetch, followRedirects?: boolean, followExternalRedirects?: boolean, siteUrl?: string } = {},
): Promise<LinkResponse & { time: number }> {
  const timeout = options.timeout || 5000
  const start = Date.now()
  const request = async (target: string, method: 'HEAD' | 'GET', redirect: RequestRedirect, deadline: number): Promise<LinkResponse> => {
    const remaining = deadline - Date.now()
    if (remaining <= 0)
      return { status: 408, statusText: 'Request Timeout', headers: {} }
    const timeoutController = new AbortController()
    const abortRequestTimeout = setTimeout(() => timeoutController.abort(), remaining)
    return await (options.fetch || $fetch).raw(safeEncodeURI(target), {
      baseURL: options.baseURL,
      method,
      redirect,
      signal: timeoutController.signal,
      retry: 3,
      retryDelay: 250,
      // the GET fallback only needs the status: stream the body and cancel it unread
      ...(method === 'GET' ? { responseType: 'stream' as const } : {}),
      headers: {
        'user-agent': 'Nuxt Link Checker',
      },
    }).then((res: any) => {
      res._data?.cancel?.().catch(() => {
        // safe to ignore: the status is already known, and a failed cancel only delays socket reuse
      })
      return { status: res.status, statusText: res.statusText, headers: toHeaders(res.headers) }
    }).catch((error: any): LinkResponse => {
      if (error?.name === 'AbortError' || timeoutController.signal.aborted)
        return { status: 408, statusText: 'Request Timeout', headers: {} }
        // an HTTP error response: report the status the server sent
      if (error?.response)
        return { status: error.response.status, statusText: error.response.statusText || '', headers: toHeaders(error.response.headers) }
        // no response at all: the link could not be reached
      return { status: UNREACHABLE_STATUS, statusText: describeNetworkError(error), headers: {} }
    }).finally(() => clearTimeout(abortRequestTimeout))
  }
  const probe = async (target: string, redirect: RequestRedirect, deadline = Date.now() + timeout): Promise<LinkResponse> => {
    const res = await request(target, 'HEAD', redirect, deadline)
    return HEAD_NOT_SUPPORTED.has(res.status) ? await request(target, 'GET', redirect, deadline) : res
  }
  // stop at the first hop, so the redirects rule sees the status and Location the link answers with
  const firstDeadline = start + timeout
  const first = await probe(link, 'manual', firstDeadline)
  const location = first.headers.location
  if (!isRedirectStatus(first.status) || typeof location !== 'string' || !location)
    return { ...first, time: Date.now() - start }
  if (options.followRedirects === false)
    return { ...first, redirect: { status: first.status, location }, time: Date.now() - start }
  // when remote fetches are disabled, follow redirects hop-by-hop under one shared deadline so a later hop cannot escape to an external host
  if (options.followExternalRedirects === false) {
    let current = first
    let currentPath = link
    const visited = new Set([normalizeRedirectVisitKey(link, options.baseURL)])
    for (let hops = 0; ; hops++) {
      const hopLocation = current.headers.location
      if (!isRedirectStatus(current.status) || typeof hopLocation !== 'string' || !hopLocation)
        return { ...current, redirect: { status: first.status, location }, time: Date.now() - start }
      const nextTarget = resolveSafeLocalRedirectTarget(hopLocation, currentPath, options.baseURL, options.siteUrl)
      if (!nextTarget)
        return { ...current, redirect: { status: first.status, location }, time: Date.now() - start }
      const visitKey = normalizeRedirectVisitKey(nextTarget, options.baseURL)
      if (visited.has(visitKey)) {
        return {
          status: UNREACHABLE_STATUS,
          statusText: 'Redirect loop',
          headers: {},
          redirect: { status: first.status, location },
          time: Date.now() - start,
        }
      }
      if (hops >= MAX_REDIRECT_HOPS) {
        return {
          status: UNREACHABLE_STATUS,
          statusText: 'Too many redirects',
          headers: {},
          redirect: { status: first.status, location },
          time: Date.now() - start,
        }
      }
      visited.add(visitKey)
      currentPath = nextTarget
      current = await probe(nextTarget, 'manual', firstDeadline)
    }
  }
  // the other rules judge where the link ends up, so follow the redirect for the final response
  const final = await probe(link, 'follow', Date.now() + timeout)
  return { ...final, redirect: { status: first.status, location }, time: Date.now() - start }
}
