import type { Rule } from '../../types'
import { defineRule } from './util.ts'

const uppercaseRe = /[A-Z]/
// percent-encoded bytes are uppercase by convention (RFC 3986) and fragments must match the element id.
// The query is case-sensitive too (RFC 3986 6.2.2.1), so only the path is checked.
const percentEncodedRe = /(%[0-9A-F]{2})/i
const queryOrHashRe = /[?#]/

export default function RuleNoUppercaseChars(): Rule {
  return defineRule({
    id: 'no-uppercase-chars',
    test({ report, link }) {
      if (link.startsWith('#'))
        return
      const suffixIndex = link.search(queryOrHashRe)
      const path = suffixIndex === -1 ? link : link.slice(0, suffixIndex)
      const suffix = suffixIndex === -1 ? '' : link.slice(suffixIndex)
      const parts = path.split(percentEncodedRe)
      // odd indexes are the captured percent-encoded bytes
      if (parts.some((part, i) => i % 2 === 0 && uppercaseRe.test(part))) {
        report({
          name: 'no-uppercase-chars',
          scope: 'warning',
          message: 'Links should not contain uppercase characters.',
          fix: parts.map((part, i) => i % 2 === 0 ? part.toLowerCase() : part).join('') + suffix,
          fixDescription: 'Convert to lowercase.',
        })
      }
    },
  })
}
