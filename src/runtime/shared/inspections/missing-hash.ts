import type { Rule, RuleReport } from '../../types'
import Fuse from 'fuse.js'
import { fixSlashes } from 'nuxt-site-config/urls'
import { defineRule } from './util.ts'

// the href holds the fragment percent-encoded, the id attribute holds it as written
function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value)
  }
  catch {
    return value
  }
}

export default function RuleMissingHash(): Rule {
  return defineRule({
    id: 'missing-hash',
    test({ link, report, ids, fromPath }) {
      const [path, hash] = link.split('#')
      if (!link.includes('#') || link.endsWith('#top'))
        return
      // a fragment on its own, such as #team, points at the current page
      // the build scan page path can end with a slash, so compare both paths without one
      if (path && (!fromPath || fixSlashes(false, path) !== fixSlashes(false, fromPath)))
        return

      if (!hash || ids.includes(hash) || ids.includes(safeDecodeURIComponent(hash)))
        return

      const fuse = new Fuse(ids, {
        threshold: 0.6,
      })
      const fixedHash = fuse.search(hash.replace('#', ''))?.[0]?.item

      const payload: RuleReport = {
        name: 'missing-hash',
        scope: 'error',
        message: `No element with id "${hash}" found.`,
      }
      if (fixedHash) {
        payload.fix = `${link.split('#')[0]}#${fixedHash}`
        payload.fixDescription = `Did you mean ${payload.fix}?`
      }

      report(payload)
    },
  })
}
