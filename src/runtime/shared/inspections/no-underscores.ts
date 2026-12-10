import type { Rule } from '../../types'
import { stringifyParsedURL } from 'ufo'
import { defineRule } from './util.ts'

export default function RuleNoUnderscores(): Rule {
  return defineRule({
    id: 'no-underscores',
    test({ url, report }) {
      if (url.pathname.includes('_')) {
        report({
          name: 'no-underscores',
          scope: 'warning',
          message: 'Links should not contain underscores.',
          fix: stringifyParsedURL({ ...url, pathname: url.pathname.replaceAll('_', '-') }),
          fixDescription: 'Replace underscores with dashes.',
        })
      }
    },
  })
}
