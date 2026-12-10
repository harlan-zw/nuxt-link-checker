import type { Rule } from '../../types'
import { stringifyParsedURL } from 'ufo'
import { defineRule } from './util.ts'

const nonAsciiRe = /[^\u0020-\u007F]/
const nonAsciiRunRe = /[^\u0020-\u007F]+/gu

// encode only the non-ascii characters, so existing percent-encoded bytes stay as they are
function encodeNonAscii(s: string): string {
  return s.replace(nonAsciiRunRe, chars => encodeURIComponent(chars))
}

export default function RuleNoNonAsciiChars(): Rule {
  return defineRule({
    id: 'no-non-ascii-chars',
    test({ link, url, report }) {
      if (link.startsWith('#'))
        return
      const fixed = { ...url }
      // test the path, query and hash individually, each fix keeps the rest of the link
      for (const key of ['pathname', 'search', 'hash'] as const) {
        if (!nonAsciiRe.test(url[key]))
          continue
        fixed[key] = encodeNonAscii(url[key])
        report({
          name: 'no-non-ascii-chars',
          scope: 'warning',
          message: 'Links should not contain non-ascii characters.',
          fix: stringifyParsedURL(fixed),
          fixDescription: 'Encode non-ascii characters.',
        })
      }
    },
  })
}
