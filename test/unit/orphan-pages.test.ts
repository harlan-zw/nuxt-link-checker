import type { ExtractedPayload, InspectionContext } from '../../src/build/report'
import { createStorage } from 'unstorage'
import { describe, expect, it } from 'vitest'
import { generateReports } from '../../src/build/report'
import { extractPayload, findOrphanPages } from '../../src/prerender'
import { createFilter } from '../../src/runtime/shared/sharedUtils'

function page(route: string, links: string[] = [], extra: Partial<ExtractedPayload> = {}): [string, ExtractedPayload] {
  return [
    route,
    {
      title: route,
      ids: [],
      links: links.map(link => ({ link, textContent: link })),
      ...extra,
    },
  ]
}

describe('findOrphanPages', () => {
  it('returns empty for single-page or empty builds', () => {
    expect(findOrphanPages([])).toEqual([])
    expect(findOrphanPages([page('/about')])).toEqual([])
  })

  it('finds prerendered pages with no inbound links from other pages', () => {
    const payloads = [
      page('/', ['/about']),
      page('/about', ['/']),
      page('/unlinked-b', ['/']),
      page('/unlinked-a', ['/about']),
    ]

    expect(findOrphanPages(payloads)).toEqual(['/unlinked-a', '/unlinked-b'])
  })

  it('excludes root, standard fallback files, and error routes', () => {
    const payloads = [
      page('/', []),
      page('/404.html', []),
      page('/200.html', []),
      page('/index.html', []),
      page('/404', []),
      page('/500', []),
      page('/error', []),
      page('/200', []),
      page('/orphan', []),
    ]

    expect(findOrphanPages(payloads)).toEqual(['/orphan'])
  })

  it('excludes routes matched by excludeLinks', () => {
    const urlFilter = createFilter({ exclude: ['/legal/**', '/landing'] })
    const payloads = [
      page('/', ['/about']),
      page('/about', ['/']),
      page('/legal/privacy', []),
      page('/landing', []),
      page('/real-orphan', []),
    ]

    expect(findOrphanPages(payloads, { urlFilter })).toEqual(['/real-orphan'])
  })

  it('does not count self-links as inbound links', () => {
    const payloads = [
      page('/', ['/about']),
      page('/about', ['/']),
      page('/self-only', ['/self-only', '/self-only/', '/self-only#top', 'https://mysite.com/self-only']),
    ]

    expect(findOrphanPages(payloads, { siteUrl: 'https://mysite.com' })).toEqual(['/self-only'])
  })

  it('matches inbound links across slashes, queries, hashes, document-relative paths, and own-site URLs', () => {
    const payloads = [
      page('/', [
        '/trailing/',
        '/queried?ref=nav#hero',
        'https://mysite.com/abs-apex',
        'https://www.mysite.com/abs-www/',
        '//mysite.com/proto-rel',
        '/encoded/hello%20world',
        '/blog/post',
      ]),
      page('/blog/post', ['sibling', '../from-parent']),
      page('/trailing', []),
      page('/queried', []),
      page('/abs-apex', []),
      page('/abs-www', []),
      page('/proto-rel', []),
      page('/encoded/hello world', []),
      page('/blog/sibling', []),
      page('/from-parent', []),
    ]

    expect(findOrphanPages(payloads, { siteUrl: 'https://mysite.com' })).toEqual([])
  })

  it('does not count external links with a matching pathname as inbound links', () => {
    const payloads = [
      page('/', ['https://other.com/orphan']),
      page('/orphan', ['/']),
    ]

    expect(findOrphanPages(payloads, { siteUrl: 'https://mysite.com' })).toEqual(['/orphan'])
  })

  it('handles non-root app baseURL, encoded dot segments, and public excludeLinks without collapsing distinct routes', () => {
    const urlFilter = createFilter({ exclude: ['/docs/legal'] })
    const payloads = [
      page('/', [
        '/docs/guide',
        '/tmp/../docs/dot-linked',
        '/tmp/%2e%2e/docs/encoded-dot',
        '/tmp/..//docs/double-slash-stay-orphan',
        '/outside-only',
        'https://mysite.com/docs/blog/post',
      ]),
      page('/guide', ['/docs/']),
      page('/dot-linked', ['/docs/']),
      page('/encoded-dot', ['/docs/']),
      page('/double-slash-stay-orphan', ['/docs/']),
      page('/legal', []),
      page('/docs/legal', []),
      page('/docs/guide', ['/docs/']),
      page('/docs/chapter', ['sibling']),
      page('/docs/sibling', []),
      page('/sibling', []),
      page('/outside-only', ['/docs/']),
      page('/chapter', ['../docs/about', '../escaped']),
      page('/about', []),
      page('/escaped', []),
      page('/blog/post', ['sibling']),
      page('/blog/sibling', []),
      page('/unlinked', []),
    ]

    // `/docs/legal` in excludeLinks suppresses `/legal` (published at `/docs/legal`),
    // NOT `/docs/legal` (published at `/docs/docs/legal`).
    expect(findOrphanPages(payloads, { baseURL: '/docs/', siteUrl: 'https://mysite.com', urlFilter })).toEqual([
      '/chapter',
      '/docs/chapter',
      '/docs/guide',
      '/docs/legal',
      '/double-slash-stay-orphan',
      '/escaped',
      '/outside-only',
      '/sibling',
      '/unlinked',
    ])
  })

  it('excludes noindex pages from orphans while keeping their outbound links', () => {
    const payloads = [
      page('/', ['/about']),
      page('/about', ['/']),
      page('/staging-preview', ['/linked-from-noindex'], { noindex: true }),
      page('/linked-from-noindex', []),
      page('/real-orphan', []),
    ]

    expect(findOrphanPages(payloads)).toEqual(['/real-orphan'])
  })

  it('excludes redirect stubs and root redirect targets passed via excludeRoutes', () => {
    const payloads = [
      page('/', []),
      page('/en', ['/en/about']),
      page('/en/about', ['/en']),
      page('/fr', []),
      page('/old-slug', []),
      page('/unlinked', []),
    ]

    expect(findOrphanPages(payloads, { excludeRoutes: ['/old-slug', '/fr'] })).toEqual(['/unlinked'])
  })
})

describe('extractPayload noindex detection', () => {
  it.each([
    ['<meta name="robots" content="noindex">', true],
    ['<meta name="robots" content="noindex, nofollow">', true],
    ['<meta name="ROBOTS" content="none">', true],
    ['<meta name="googlebot" content="follow, noindex">', true],
    ['<meta name="robots" content="index, follow">', undefined],
    ['<div>no meta</div>', undefined],
  ])('parses %s -> noindex=%s', async (html, expected) => {
    const payload = await extractPayload(`<html><head>${html}</head><body></body></html>`)
    expect(payload.noindex).toBe(expected)
  })
})

describe('generateReports with orphan pages', () => {
  function createContext(orphanPages: string[]) {
    const storage = createStorage()
    const ctx = {
      storage,
      storageFilepath: '/tmp/report',
      totalRoutes: 3,
      version: '6.1.0',
      orphanPages,
      config: {
        report: {
          markdown: true,
          html: true,
          json: true,
        },
      },
      nitro: {
        logger: {
          info() {},
          log() {},
        },
      },
    } as unknown as InspectionContext
    return { storage, ctx }
  }

  it('includes orphan pages in markdown and html reports without turning them into errors or breaking json shape', async () => {
    const { storage, ctx } = createContext(['/landing', '/old-promo'])
    await generateReports([], ctx)

    const markdown = await storage.getItem<string>('link-checker-report.md')
    expect(markdown).toContain('- **Total errors:** 0')
    expect(markdown).toContain('- **Orphan pages:** 2')
    expect(markdown).toContain('## Orphan Pages')
    expect(markdown).toContain('- `/landing`')
    expect(markdown).toContain('- `/old-promo`')

    const html = await storage.getItem<string>('link-checker-report.html')
    expect(html).toContain('Orphan Pages (2)')
    expect(html).toContain('/landing')
    expect(html).toContain('/old-promo')

    const json = await storage.getItem('link-checker-report.json')
    expect(json).toEqual([])
  })

  it('omits orphan sections when there are no orphan pages', async () => {
    const { storage, ctx } = createContext([])
    await generateReports([], ctx)

    const markdown = await storage.getItem<string>('link-checker-report.md')
    expect(markdown).not.toContain('Orphan pages')
    expect(markdown).not.toContain('## Orphan Pages')

    const html = await storage.getItem<string>('link-checker-report.html')
    expect(html).not.toContain('Orphan Pages')
  })

  it('preserves dollar signs in HTML reports, encodes line breaks and backticks in Markdown, and prefixes baseURL on HTML orphan links', async () => {
    const { storage, ctx } = createContext(['/price/$&-deal', '/post/`code`', '/line\n\nbreak'])
    ctx.baseURL = '/docs/'
    await generateReports([], ctx)

    const html = await storage.getItem<string>('link-checker-report.html')
    expect(html).toContain('href="/docs/price/$&amp;-deal"')
    expect(html).not.toContain('<!-- REPORT -->')

    const markdown = await storage.getItem<string>('link-checker-report.md')
    expect(markdown).toContain('- `` /post/`code` ``')
    expect(markdown).toContain('- `/line%0A%0Abreak`')
  })
})
