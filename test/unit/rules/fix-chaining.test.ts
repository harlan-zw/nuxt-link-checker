import { describe, expect, it } from 'vitest'
import { inspect } from '../../../src/runtime/shared/inspect'
import RuleAbsoluteSiteUrls from '../../../src/runtime/shared/inspections/absolute-site-urls'
import RuleNoDoubleSlashes from '../../../src/runtime/shared/inspections/no-double-slashes'
import RuleNoNonAsciiChars from '../../../src/runtime/shared/inspections/no-non-ascii-chars'
import RuleNoUnderscores from '../../../src/runtime/shared/inspections/no-underscores'
import RuleTrailingSlash from '../../../src/runtime/shared/inspections/trailing-slash'

const siteConfig = { url: 'https://example.com', trailingSlash: false }

describe('rule fixes keep the rest of the link', () => {
  it.each([
    ['/my_page?x=1#top', '/my-page?x=1#top'],
    ['https://example.com/my_page?x=1', 'https://example.com/my-page?x=1'],
    ['https://www.example.com/my_page#top', 'https://www.example.com/my-page#top'],
  ])('no-underscores fixes %s to %s', (link, fix) => {
    expect(inspect({ link, siteConfig }, [RuleNoUnderscores()]).fix).toBe(fix)
  })

  it.each([
    ['https://example.com/foo?x=1#bar', '/foo?x=1#bar'],
    ['https://www.example.com/foo', '/foo'],
    ['https://example.com', '/'],
    ['https://example.com?x=1', '/?x=1'],
  ])('absolute-site-urls fixes %s to %s', (link, fix) => {
    expect(inspect({ link, siteConfig }, [RuleAbsoluteSiteUrls()]).fix).toBe(fix)
  })

  it('absolute-site-urls proposes no fix for a fake absolute link', () => {
    expect(inspect({ link: '//oops', siteConfig }, [RuleAbsoluteSiteUrls()]).fix).toBe('//oops')
  })

  it.each([
    ['/café?x=1#a', '/caf%C3%A9?x=1#a'],
    ['/menu?q=café', '/menu?q=caf%C3%A9'],
    ['/menu#café', '/menu#caf%C3%A9'],
    ['/café?q=thé#crème', '/caf%C3%A9?q=th%C3%A9#cr%C3%A8me'],
    ['https://example.com/café?x=1', 'https://example.com/caf%C3%A9?x=1'],
    ['/caf%C3%A9/thé', '/caf%C3%A9/th%C3%A9'],
  ])('no-non-ascii-chars fixes %s to %s', (link, fix) => {
    expect(inspect({ link, siteConfig }, [RuleNoNonAsciiChars()]).fix).toBe(fix)
  })

  it.each([
    ['/a//b?x=1#top', '/a/b?x=1#top'],
    ['https://a.com//a?x=1', 'https://a.com/a?x=1'],
  ])('no-double-slashes fixes %s to %s', (link, fix) => {
    expect(inspect({ link, siteConfig: { url: 'https://a.com' } }, [RuleNoDoubleSlashes()]).fix).toBe(fix)
  })
})

describe('rule fixes chain on the current link', () => {
  it('applies a later path fix on top of an earlier path fix', () => {
    const result = inspect({ link: '/a//my_page?x=1', siteConfig }, [RuleNoDoubleSlashes(), RuleNoUnderscores()])

    expect(result.warning?.map(w => w.name)).toEqual(['no-double-slashes', 'no-underscores'])
    expect(result.fix).toBe('/a/my-page?x=1')
  })

  it('applies trailing-slash after no-underscores', () => {
    const result = inspect(
      { link: '/my_page?x=1#top', siteConfig: { ...siteConfig, trailingSlash: true } },
      [RuleNoUnderscores(), RuleTrailingSlash()],
    )

    expect(result.fix).toBe('/my-page/?x=1#top')
  })

  it('chains every default rule on an absolute link with a query', () => {
    const result = inspect({ link: 'https://example.com/My_Page?q=café', siteConfig })

    expect(result.warning?.map(w => w.name)).toEqual([
      'no-non-ascii-chars',
      'no-underscores',
      'no-uppercase-chars',
      'absolute-site-urls',
    ])
    expect(result.fix).toBe('/my-page?q=caf%C3%A9')
    expect(inspect({ link: result.fix!, siteConfig }).passes).toBe(true)
  })
})

describe('rule scope follows the original link', () => {
  it('still checks the link text of an internal link that redirects to another host', () => {
    const result = inspect({
      link: '/old',
      textContent: 'click here',
      siteConfig,
      response: { status: 200, statusText: 'OK', headers: {}, redirect: { status: 301, location: 'https://other.com/new' } } as any,
    })

    expect(result.warning?.map(w => w.name)).toEqual(['redirects', 'link-text'])
    expect(result.fix).toBe('https://other.com/new')
  })
})
