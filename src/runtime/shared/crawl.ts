import type { $Fetch } from 'ofetch'
import { $fetch } from 'ofetch'
import { isHttpOrProtocolRelativeLink, isNonFetchableLink, isRedirectStatus, resolveDocumentRelativeLink, resolveOwnSiteLink, stripAppBase } from './inspections/util.ts'

type MaybePromise<T> = T | Promise<T>

/** The first hop of a link that redirects. */
export interface LinkRedirect { status: number, location: string }

/** The final response of a link, after any redirects. `redirect` is the first hop when the link redirects. */
export interface LinkResponse { status: number, statusText: string, headers: Record<string, any>, redirect?: LinkRedirect }

const responses: Record<string, MaybePromise<LinkResponse>> = {}

const MockSuccessResponse = Promise.resolve({ status: 200, statusText: 'OK', headers: {} })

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

export async function getLinkResponse({ link, fromPath, trailingSlash, timeout, fetchRemoteUrls, baseURL, appBaseURL, siteUrl, fetch, isInStorage }: GetLinkResponseOptions): Promise<LinkResponse | null> {
  // a browser resolves a document-relative link against the page URL, not the site root
  if (fromPath !== undefined)
    link = resolveDocumentRelativeLink(link, fromPath, trailingSlash)
  // if the link has an anchor on it, do the request without the anchor
  if (link.includes('#') && !link.startsWith('#'))
    link = link.split('#')[0]!
  // resolve absolute links targeting the site's own host to their internal path so they are checked locally
  const ownSitePath = resolveOwnSiteLink(link, siteUrl)
  if (ownSitePath !== null) {
    const fetchPath = safeDecodeURI(ownSitePath)
    const appPath = stripAppBase(ownSitePath, appBaseURL)
    if (appPath !== null) {
      const routeKey = safeDecodeURI(appPath)
      if (routeKey in responses)
        return responses[routeKey]!
      if (isInStorage(routeKey)) {
        responses[routeKey] = Promise.resolve({ status: 200, statusText: 'OK', headers: { 'X-Nuxt-Prerendered': true } })
        return responses[routeKey]!
      }
      responses[routeKey] = crawlFetch(fetchPath, { timeout, baseURL, fetch })
      return responses[routeKey]!
    }
    // own-site URL outside appBaseURL: never collide with app route keys in responses or public storage
    const externalKey = safeDecodeURI(link)
    if (externalKey in responses)
      return responses[externalKey]!
    responses[externalKey] = crawlFetch(fetchPath, { timeout, baseURL, fetch })
    return responses[externalKey]!
  }
  link = safeDecodeURI(link)
  if (link in responses) {
    return responses[link]!
  }
  // an anchor without an href has nothing to fetch
  if (!link || isNonFetchableLink(link)) {
    return null
  }
  if (isInStorage(link)) {
    responses[link] = Promise.resolve({ status: 200, statusText: 'OK', headers: { 'X-Nuxt-Prerendered': true } })
    return responses[link]!
  }
  // handle external absolute links
  if (isHttpOrProtocolRelativeLink(link)) {
    responses[link] = fetchRemoteUrls ? crawlFetch(link, { timeout, baseURL, fetch }) : MockSuccessResponse
    return responses[link]!
  }
  // relative link in dev?
  responses[link] = crawlFetch(link, { timeout, baseURL, fetch })
  return responses[link]!
}

export function setLinkResponse(link: string, response: Promise<LinkResponse>): void {
  responses[link] = response
}

export async function getResolvedLinkResponses(): Promise<Record<string, LinkResponse>> {
  // wait for all responses to resolve
  const data: Record<string, LinkResponse> = {}
  for (const link in responses) {
    data[link] = await responses[link]!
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

export async function crawlFetch(link: string, options: { timeout?: number, baseURL?: string, fetch?: $Fetch, followRedirects?: boolean } = {}): Promise<LinkResponse & { time: number }> {
  const timeout = options.timeout || 5000
  const start = Date.now()
  const request = async (method: 'HEAD' | 'GET', redirect: RequestRedirect): Promise<LinkResponse> => {
    const timeoutController = new AbortController()
    const abortRequestTimeout = setTimeout(() => timeoutController.abort(), timeout)
    return await (options.fetch || $fetch).raw(encodeURI(link), {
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
  const probe = async (redirect: RequestRedirect): Promise<LinkResponse> => {
    const res = await request('HEAD', redirect)
    return HEAD_NOT_SUPPORTED.has(res.status) ? await request('GET', redirect) : res
  }
  // stop at the first hop, so the redirects rule sees the status and Location the link answers with
  const first = await probe('manual')
  const location = first.headers.location
  if (!isRedirectStatus(first.status) || typeof location !== 'string' || !location)
    return { ...first, time: Date.now() - start }
  if (options.followRedirects === false)
    return { ...first, redirect: { status: first.status, location }, time: Date.now() - start }
  // the other rules judge where the link ends up, so follow the redirect for the final response
  const final = await probe('follow')
  return { ...final, redirect: { status: first.status, location }, time: Date.now() - start }
}
