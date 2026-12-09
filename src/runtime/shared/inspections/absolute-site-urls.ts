import type { Rule } from '../../types'
import { defineRule } from './util.ts'

export default function RuleAbsoluteSiteUrls(): Rule {
  return defineRule({
    id: 'absolute-site-urls',
    test({ report, url, siteConfig }) {
      if (!url.host)
        return // ignore relative links

      // a fake absolute link such as //oops has no path to keep, no-double-slashes fixes it
      const pathname = url.pathname || (url.protocol ? '/' : '')
      report({
        name: 'absolute-site-urls',
        scope: 'warning',
        message: 'Internal links should be relative.',
        tip: 'Using internal links that start with / is recommended to avoid issues when deploying your site to different domain names',
        fix: pathname && pathname + url.search + url.hash,
        fixDescription: `Remove ${siteConfig.url!}.`,
      })
    },
  })
}
