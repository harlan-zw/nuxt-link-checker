import type { Rule } from '../../types'
import { withoutTrailingSlash } from 'ufo'
import { defineRule, normalizeRootPathname, parseHttpUrl } from './util.ts'

const uppercaseRe = /[A-Z]/
// percent-encoded bytes are uppercase by convention (RFC 3986) and fragments must match the element id.
// The query is case-sensitive too (RFC 3986 6.2.2.1), so only the path is checked.
const percentEncodedRe = /(%[0-9A-F]{2})/i
const queryOrHashRe = /[?#]/

export default function RuleNoUppercaseChars(): Rule {
  return defineRule({
    id: 'no-uppercase-chars',
    test({ report, link, appBaseURL }) {
      if (link.startsWith('#'))
        return
      const suffixIndex = link.search(queryOrHashRe)
      const path = suffixIndex === -1 ? link : link.slice(0, suffixIndex)
      const suffix = suffixIndex === -1 ? '' : link.slice(suffixIndex)
      // Preserve a configured non-root app base prefix (e.g. `/Docs/`) so lowercasing does not break routes under it,
      // including on own-site absolute links and paths with dot segments (e.g. `/tmp/../Docs/about`).
      let preservedPrefix = ''
      let checkPath = path
      if (appBaseURL && appBaseURL !== '/') {
        const normalizedBase = withoutTrailingSlash(appBaseURL)
        if (normalizedBase && normalizedBase !== '/') {
          let originPrefix = ''
          let pathname = path
          const parsedUrl = parseHttpUrl(path)
          if (parsedUrl) {
            originPrefix = path.trim().startsWith('//') ? `//${parsedUrl.host}` : `${parsedUrl.protocol}//${parsedUrl.host}`
            pathname = parsedUrl.pathname
          }
          else {
            pathname = normalizeRootPathname(path)
          }
          if (pathname === normalizedBase || pathname.startsWith(`${normalizedBase}/`)) {
            preservedPrefix = `${originPrefix}${normalizedBase}`
            checkPath = pathname.slice(normalizedBase.length)
          }
        }
      }
      const parts = checkPath.split(percentEncodedRe)
      // odd indexes are the captured percent-encoded bytes
      if (parts.some((part, i) => i % 2 === 0 && uppercaseRe.test(part))) {
        report({
          name: 'no-uppercase-chars',
          scope: 'warning',
          message: 'Links should not contain uppercase characters.',
          fix: preservedPrefix + parts.map((part, i) => i % 2 === 0 ? part.toLowerCase() : part).join('') + suffix,
          fixDescription: 'Convert to lowercase.',
        })
      }
    },
  })
}
