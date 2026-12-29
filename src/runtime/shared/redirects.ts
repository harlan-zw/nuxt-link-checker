import type { Rule, RuleReport } from '../types'
import { defineRule, isErrorStatus, isRedirectStatus } from './inspections/util.ts'

function readLocation(headers: any): string | undefined {
  const location = typeof headers?.get === 'function' ? headers.get('location') : headers?.location
  return typeof location === 'string' && location ? location : undefined
}

/**
 * The first hop of a link. When `crawlFetch` follows a redirect, it records the first hop as `response.redirect`.
 * A response that was not followed is its own first hop.
 */
function firstHop(response: any): { status: unknown, location?: string } | undefined {
  if (!response)
    return
  if (response.redirect)
    return response.redirect
  return { status: response.status, location: readLocation(response.headers) }
}

const UNSAFE_REDIRECT_FIX_RE = /["'<>]/

function isSafeRedirectFix(location: string): boolean {
  const trimmed = location.trim()
  if (!trimmed || UNSAFE_REDIRECT_FIX_RE.test(trimmed))
    return false
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i)
    if (code <= 0x1F || code === 0x7F)
      return false
  }
  // allow http(s) URLs, protocol-relative URLs, and relative paths; reject javascript:, data:, vbscript:, etc.
  if (/^[a-z][a-z\d+\-.]*:/i.test(trimmed))
    return /^https?:\/\//i.test(trimmed)
  return true
}

export default function RuleRedirects(): Rule {
  return defineRule({
    id: 'redirects',
    test({ report, response }) {
      const hop = firstHop(response)
      if (!hop || !isRedirectStatus(hop.status))
        return

      const payload: RuleReport = {
        name: 'redirects',
        scope: 'warning',
        message: 'Should not redirect.',
        tip: 'Redirects use up your crawl budget and increase loading times, it\'s recommended to avoid them when possible.',
      }

      if (hop.location && !isErrorStatus(response?.status) && isSafeRedirectFix(hop.location)) {
        payload.fix = hop.location
        payload.fixDescription = `Set to redirect URL ${hop.location}.`
      }

      report(payload)
    },
  })
}
