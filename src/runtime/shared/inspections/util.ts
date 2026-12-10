import type { Rule } from '../../types'
import { fixSlashes } from 'nuxt-site-config/urls'
import { hasProtocol } from 'ufo'

const FILE_EXTENSION_RE = /\.([0-9a-z]+)$/i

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
 * The link keeps its characters as written. Other links are returned unchanged.
 */
export function resolveDocumentRelativeLink(link: string, fromPath: string, trailingSlash?: boolean): string {
  if (!link || link.startsWith('/') || link.startsWith('#') || hasProtocol(link) || isNonFetchableLink(link))
    return link
  const pagePath = fixSlashes(Boolean(trailingSlash), fromPath || '/')
  const suffixStart = link.search(/[?#]/)
  const path = suffixStart === -1 ? link : link.slice(0, suffixStart)
  const suffix = suffixStart === -1 ? '' : link.slice(suffixStart)
  // a query on its own keeps the page path
  if (!path)
    return `${pagePath}${suffix}`
  const directory = pagePath.slice(0, pagePath.lastIndexOf('/') + 1)
  return `${removeDotSegments(`${directory}${path}`)}${suffix}`
}

// 300 and 304 are 3xx statuses, but they do not redirect the client
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export function isRedirectStatus(status: unknown): boolean {
  return typeof status === 'number' && REDIRECT_STATUSES.has(status)
}

export function isErrorStatus(status: unknown): boolean {
  return typeof status === 'number' && (status < 200 || status >= 400)
}
