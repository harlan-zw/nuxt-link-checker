import type { Rule } from '../../types'
import { defineRule, isNonFetchableLink, resolveDocumentRelativeLink } from './util.ts'

export default function RuleNoDocumentRelative(): Rule {
  return defineRule({
    id: 'no-baseless', // TODO rename to no-document-relative
    test({ link, fromPath, siteConfig, report }) {
      // an anchor without an href is for no-missing-href
      if (!link.trim() || link.startsWith('#') || link.startsWith('/') || link.startsWith('http') || isNonFetchableLink(link))
        return

      const fix = resolveDocumentRelativeLink(link, fromPath, siteConfig?.trailingSlash)
      report({
        name: 'no-baseless',
        scope: 'warning',
        message: 'Links should be root relative.',
        fix,
        fixDescription: `Use the root relative path ${fix}.`,
      })
    },
  })
}
