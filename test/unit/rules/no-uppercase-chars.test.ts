import type { RuleTestContext } from '../../../src/runtime/types'
import { describe, expect, it } from 'vitest'
import { inspect } from '../../../src/runtime/shared/inspect'
import RuleAbsoluteSiteUrls from '../../../src/runtime/shared/inspections/absolute-site-urls'
import RuleNoDocumentRelative from '../../../src/runtime/shared/inspections/no-baseless'
import RuleNoUppercaseChars from '../../../src/runtime/shared/inspections/no-uppercase-chars'
import { runRule } from './util'

describe('rule no-uppercase-chars', () => {
  it('works', () => {
    expect(runRule({ link: '/PAGE' } as RuleTestContext, RuleNoUppercaseChars())).toMatchInlineSnapshot(`
      {
        "error": [],
        "fix": "/page",
        "link": "/PAGE",
        "passes": false,
        "textContent": undefined,
        "warning": [
          {
            "fix": "/page",
            "fixDescription": "Convert to lowercase.",
            "message": "Links should not contain uppercase characters.",
            "name": "no-uppercase-chars",
            "scope": "warning",
          },
        ],
      }
    `)

    expect(runRule({ link: '/this/IS/a/TEEST' } as RuleTestContext, RuleNoUppercaseChars())).toMatchInlineSnapshot(`
      {
        "error": [],
        "fix": "/this/is/a/teest",
        "link": "/this/IS/a/TEEST",
        "passes": false,
        "textContent": undefined,
        "warning": [
          {
            "fix": "/this/is/a/teest",
            "fixDescription": "Convert to lowercase.",
            "message": "Links should not contain uppercase characters.",
            "name": "no-uppercase-chars",
            "scope": "warning",
          },
        ],
      }
    `)
  })
  it ('excludes external URLs', () => {
    // wikipedia
    expect(runRule({ link: 'https://en.wikipedia.org/wiki/URL' } as RuleTestContext, RuleNoUppercaseChars())).toMatchInlineSnapshot(`
      {
        "error": [],
        "fix": "https://en.wikipedia.org/wiki/URL",
        "link": "https://en.wikipedia.org/wiki/URL",
        "passes": true,
        "textContent": undefined,
        "warning": [],
      }
    `)
  })
  it('ignores percent-encoded bytes', () => {
    const res = runRule({ link: '/search?q=caf%C3%A9' } as RuleTestContext, RuleNoUppercaseChars())
    expect(res.passes).toBe(true)
    expect(res.warning).toEqual([])
  })
  it('ignores the hash fragment', () => {
    const res = runRule({ link: '/about#Team' } as RuleTestContext, RuleNoUppercaseChars())
    expect(res.passes).toBe(true)
    expect(res.warning).toEqual([])
  })
  it('keeps percent-encoding and hash when fixing', () => {
    const res = runRule({ link: '/Caf%C3%A9#Team' } as RuleTestContext, RuleNoUppercaseChars())
    expect(res.passes).toBe(false)
    expect(res.fix).toBe('/caf%C3%A9#Team')
  })
  it('ignores the query', () => {
    // RFC 3986 6.2.2.1: only the scheme and host are case-insensitive
    const res = runRule({ link: '/search?utm_source=Google' } as RuleTestContext, RuleNoUppercaseChars())
    expect(res.passes).toBe(true)
    expect(res.warning).toEqual([])
  })
  it('keeps the query and hash when fixing the path', () => {
    const res = runRule({ link: '/Foo?A=B#Hash' } as RuleTestContext, RuleNoUppercaseChars())
    expect(res.passes).toBe(false)
    expect(res.fix).toBe('/foo?A=B#Hash')
  })
  it('preserves uppercase characters in a configured appBaseURL prefix', () => {
    const clean = runRule({ link: '/Docs/about', appBaseURL: '/Docs/' } as RuleTestContext, RuleNoUppercaseChars())
    expect(clean.passes).toBe(true)
    expect(clean.warning).toEqual([])

    const mixed = runRule({ link: '/Docs/About', appBaseURL: '/Docs/' } as RuleTestContext, RuleNoUppercaseChars())
    expect(mixed.passes).toBe(false)
    expect(mixed.fix).toBe('/Docs/about')

    const chained = inspect(
      { link: 'about', fromPath: '/Docs/', appBaseURL: '/Docs/', siteConfig: { url: 'https://example.com' } as any },
      [RuleNoDocumentRelative(), RuleNoUppercaseChars()],
    )
    expect(chained.fix).toBe('/Docs/about')
    expect(chained.warning?.map(w => w.name)).toEqual(['no-baseless'])

    const dotSegment = runRule({ link: '/tmp/../Docs/about', appBaseURL: '/Docs/' } as RuleTestContext, RuleNoUppercaseChars())
    expect(dotSegment.passes).toBe(true)

    const dotSegmentUpper = runRule({ link: '/tmp/../Docs/About', appBaseURL: '/Docs/' } as RuleTestContext, RuleNoUppercaseChars())
    expect(dotSegmentUpper.fix).toBe('/Docs/about')

    const ownSiteClean = inspect(
      { link: 'https://example.com/Docs/about', appBaseURL: '/Docs/', siteConfig: { url: 'https://example.com' } as any },
      [RuleNoUppercaseChars(), RuleAbsoluteSiteUrls()],
    )
    expect(ownSiteClean.fix).toBe('/Docs/about')
    expect(ownSiteClean.warning?.map(w => w.name)).toEqual(['absolute-site-urls'])

    const ownSiteUpper = inspect(
      { link: 'https://example.com/Docs/About', appBaseURL: '/Docs/', siteConfig: { url: 'https://example.com' } as any },
      [RuleNoUppercaseChars(), RuleAbsoluteSiteUrls()],
    )
    expect(ownSiteUpper.fix).toBe('/Docs/about')
    expect(ownSiteUpper.warning?.map(w => w.name)).toEqual(['no-uppercase-chars', 'absolute-site-urls'])
  })
})
