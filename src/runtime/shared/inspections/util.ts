import type { Rule } from '../../types'
import { fixSlashes } from 'nuxt-site-config/urls'
import { hasProtocol, withoutTrailingSlash } from 'ufo'

const FILE_EXTENSION_RE = /\.([0-9a-z]+)$/i
const HTTP_SCHEME_RE = /^https?:/i
const DOT_SEGMENT_RE = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i
const URL_NORMALIZE_ORIGIN = 'http://link-checker.invalid'

/** Fold a leading `www.` and lowercase a host so `www.example.com` matches `example.com`. */
export function foldWwwHost(host: string | false | undefined | null): string {
  return (host || '').toLowerCase().replace(/^www\./, '')
}

/** Whether a link uses an HTTP(S) scheme or protocol-relative prefix (`//`). */
export function isHttpOrProtocolRelativeLink(link: string): boolean {
  const trimmed = link.trim()
  return HTTP_SCHEME_RE.test(trimmed) || trimmed.startsWith('//')
}

/** Parse an HTTP(S) or protocol-relative URL using WHATWG URL semantics, or return `null`. */
export function parseHttpUrl(input: string): URL | null {
  const trimmed = input.trim()
  if (HTTP_SCHEME_RE.test(trimmed)) {
    try {
      return new URL(trimmed)
    }
    catch {
      return null
    }
  }
  if (trimmed.startsWith('//') && !trimmed.startsWith('///')) {
    try {
      return new URL(`https:${trimmed}`)
    }
    catch {
      return null
    }
  }
  return null
}

/**
 * If `link` is an HTTP(S) or protocol-relative URL targeting `siteUrl`'s host (ignoring a leading `www.`),
 * return its normalized internal `pathname + search`. Otherwise return `null`.
 */
export function resolveOwnSiteLink(link: string, siteUrl?: string): string | null {
  if (!siteUrl)
    return null
  const normalizedSiteUrl = siteUrl.trim()
  if (!normalizedSiteUrl || (normalizedSiteUrl.startsWith('/') && !normalizedSiteUrl.startsWith('//')))
    return null
  const siteParsed = parseHttpUrl(isHttpOrProtocolRelativeLink(normalizedSiteUrl) ? normalizedSiteUrl : `https://${normalizedSiteUrl}`)
  const siteHost = foldWwwHost(siteParsed?.host)
  if (!siteHost)
    return null
  const linkParsed = parseHttpUrl(link)
  const linkHost = foldWwwHost(linkParsed?.host)
  if (!linkHost || linkHost !== siteHost)
    return null
  return `${linkParsed!.pathname || '/'}${linkParsed!.search}`
}

/**
 * Prefix an app-relative route key with `appBaseURL` to get its public URL path,
 * even when `appRoute` already starts with the same prefix (e.g. `/docs/chapter` under `/docs/` -> `/docs/docs/chapter`).
 */
export function prefixAppBase(appRoute: string, appBaseURL?: string): string {
  if (!appBaseURL || appBaseURL === '/')
    return appRoute
  const normalizedBase = withoutTrailingSlash(appBaseURL)
  if (!normalizedBase || normalizedBase === '/')
    return appRoute
  return appRoute === '/' ? `${normalizedBase}/` : `${normalizedBase}${appRoute}`
}

/** Normalize root-relative dot segments (including `%2e` / `%2e%2e`) with WHATWG URL semantics. */
export function normalizeRootPathname(rawPathname: string): string {
  if (!rawPathname.startsWith('/') || rawPathname.startsWith('//') || !DOT_SEGMENT_RE.test(rawPathname))
    return rawPathname
  try {
    return new URL(rawPathname, URL_NORMALIZE_ORIGIN).pathname
  }
  catch {
    return rawPathname
  }
}

/**
 * Map a public site-relative path (optionally with a query string) to an app-relative route key
 * under `appBaseURL`. Returns `null` when `appBaseURL` is non-root and `path` lies outside it.
 */
export function stripAppBase(path: string, appBaseURL?: string): string | null {
  const queryStart = path.indexOf('?')
  const rawPathname = queryStart === -1 ? path : path.slice(0, queryStart)
  const search = queryStart === -1 ? '' : path.slice(queryStart)
  const pathname = normalizeRootPathname(rawPathname)
  if (!appBaseURL || appBaseURL === '/')
    return `${pathname}${search}`
  const normalizedBase = withoutTrailingSlash(appBaseURL)
  if (!normalizedBase || normalizedBase === '/')
    return `${pathname}${search}`
  if (pathname !== normalizedBase && !pathname.startsWith(`${normalizedBase}/`))
    return null
  return `${pathname.slice(normalizedBase.length) || '/'}${search}`
}

export function hasConfiguredFileExtension(path: string, fileExtensions: unknown): boolean {
  if (!Array.isArray(fileExtensions))
    return false

  const extension = path.match(FILE_EXTENSION_RE)?.[1]?.toLowerCase()
  return !!extension && fileExtensions.some(extra =>
    typeof extra === 'string' && extra.replace(/^\./, '').toLowerCase() === extension,
  )
}

export function defineRule(rule: Rule): Rule {
  return rule
}

export function isNonFetchableLink(link: string): boolean {
  const trimmedLink = link.trim().toLowerCase()
  return trimmedLink.startsWith('javascript:') || trimmedLink.startsWith('blob:') || trimmedLink.startsWith('data:') || trimmedLink.startsWith('mailto:')
    || trimmedLink.startsWith('tel:') || trimmedLink.startsWith('vbscript:')
    || trimmedLink.startsWith('#')
}

// RFC 3986 §5.2.4, on a path that starts with a slash
function removeDotSegments(path: string): string {
  const segments = path.split('/')
  const output: string[] = []
  for (const [i, segment] of segments.entries()) {
    const isLast = i === segments.length - 1
    if (segment === '.' || segment === '..') {
      // keep the leading empty segment, so the path stays root relative
      if (segment === '..' && output.length > 1)
        output.pop()
      if (isLast)
        output.push('')
      continue
    }
    output.push(segment)
  }
  return output.join('/')
}

/**
 * Resolve a document-relative link, such as `foo` or `../foo`, to a root-relative path.
 *
 * A browser resolves the link against the page URL, so the page's trailing slash decides the directory:
 * `foo` on `/blog/post` is `/blog/foo`, and on `/blog/post/` it is `/blog/post/foo`.
 * A page path that ends with a slash keeps it, other page paths follow `trailingSlash`.
 * The link keeps its characters as written. Other links are returned unchanged.
 */
export function resolveDocumentRelativeLink(link: string, fromPath: string, trailingSlash?: boolean): string {
  // a browser ignores whitespace around an href
  const trimmed = link.trim()
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('#') || hasProtocol(trimmed) || isNonFetchableLink(trimmed))
    return link
  const page = fromPath || '/'
  const pagePath = page.endsWith('/') ? page : fixSlashes(Boolean(trailingSlash), page)
  const suffixStart = trimmed.search(/[?#]/)
  const path = suffixStart === -1 ? trimmed : trimmed.slice(0, suffixStart)
  const suffix = suffixStart === -1 ? '' : trimmed.slice(suffixStart)
  // a query on its own keeps the page path
  if (!path)
    return `${pagePath}${suffix}`
  const directory = pagePath.slice(0, pagePath.lastIndexOf('/') + 1)
  // a path that starts with // would name another host, and escape the public directory in the storage check
  const resolved = removeDotSegments(`${directory}${path}`).replace(/^\/{2,}/, '/')
  return `${resolved}${suffix}`
}

// 300 and 304 are 3xx statuses, but they do not redirect the client
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export function isRedirectStatus(status: unknown): boolean {
  return typeof status === 'number' && REDIRECT_STATUSES.has(status)
}

export function isErrorStatus(status: unknown): boolean {
  return typeof status === 'number' && (status < 200 || status >= 400)
}
