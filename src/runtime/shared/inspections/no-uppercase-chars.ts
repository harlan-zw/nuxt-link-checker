import type { Rule } from '../../types'
import { defineRule } from './util.ts'

const uppercaseRe = /[A-Z]/
// percent-encoded bytes are uppercase by convention (RFC 3986) and fragments must match the element id
const percentEncodedRe = /(%[0-9A-F]{2})/i

export default function RuleNoUppercaseChars(): Rule {
  return defineRule({
    id: 'no-uppercase-chars',
    test({ report, link }) {
      if (link.startsWith('#'))
        return
      const hashIndex = link.indexOf('#')
      const path = hashIndex === -1 ? link : link.slice(0, hashIndex)
      const hash = hashIndex === -1 ? '' : link.slice(hashIndex)
      const parts = path.split(percentEncodedRe)
      // odd indexes are the captured percent-encoded bytes
      if (parts.some((part, i) => i % 2 === 0 && uppercaseRe.test(part))) {
        report({
          name: 'no-uppercase-chars',
          scope: 'warning',
          message: 'Links should not contain uppercase characters.',
          fix: parts.map((part, i) => i % 2 === 0 ? part.toLowerCase() : part).join('') + hash,
          fixDescription: 'Convert to lowercase.',
        })
      }
    },
  })
}
