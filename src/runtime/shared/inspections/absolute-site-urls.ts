import type { Rule } from '../../types'
import { defineRule } from './util.ts'

export default function RuleAbsoluteSiteUrls(): Rule {
  return defineRule({
    id: 'absolute-site-urls',
    test({ report, url, siteConfig }) {
      if (!url.host)
        return // ignore relative links

      report({
        name: 'absolute-site-urls',
        scope: 'warning',
        message: 'Internal links should be relative.',
        tip: 'Using internal links that start with / is recommended to avoid issues when deploying your site to different domain names',
        fix: (url.pathname || '/') + url.search + url.hash,
        fixDescription: `Remove ${siteConfig.url!}.`,
      })
    },
  })
}
