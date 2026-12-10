import type { RuleTestContext } from '../../../src/runtime/types'
import { describe, expect, it } from 'vitest'
import RuleNoDocumentRelative from '../../../src/runtime/shared/inspections/no-baseless'
import { runRule } from './util'

describe('rule no-baseless', () => {
  it('works', () => {
    const ctx = {
      link: 'my-post',
      response: { status: 200 },
      fromPath: '/my-blog',
    } as RuleTestContext

    expect(runRule(ctx, RuleNoDocumentRelative())).toMatchInlineSnapshot(`
      {
        "error": [],
        "fix": "/my-post",
        "link": "my-post",
        "passes": false,
        "textContent": undefined,
        "warning": [
          {
            "fix": "/my-post",
            "fixDescription": "Use the root relative path /my-post.",
            "message": "Links should be root relative.",
            "name": "no-baseless",
            "scope": "warning",
          },
        ],
      }
    `)
  })
})

describe('rule no-baseless on an anchor without an href', () => {
  it('leaves it to no-missing-href', () => {
    const ctx = { link: '', role: 'button', fromPath: '/about' } as RuleTestContext
    expect(runRule(ctx, RuleNoDocumentRelative()).passes).toBe(true)
  })
})

describe('rule no-baseless fix resolves against the page URL', () => {
  function fix(link: string, fromPath: string, trailingSlash: boolean) {
    const ctx = {
      link,
      response: { status: 200 },
      fromPath,
      siteConfig: { trailingSlash },
    } as unknown as RuleTestContext
    return runRule(ctx, RuleNoDocumentRelative()).fix
  }

  it.each([
    // a browser on /blog/post resolves these against /blog/
    ['foo', '/blog/foo'],
    ['./foo', '/blog/foo'],
    ['../foo', '/foo'],
    ['foo?page=2#top', '/blog/foo?page=2#top'],
    ['?page=2', '/blog/post?page=2'],
    ['café', '/blog/café'],
    ['./', '/blog/'],
    ['..', '/'],
  ])('trailingSlash false: %s on /blog/post fixes to %s', (link, expected) => {
    expect(fix(link, '/blog/post', false)).toBe(expected)
  })

  it.each([
    // a browser on /blog/post/ resolves these against /blog/post/
    ['foo', '/blog/post/foo'],
    ['./foo', '/blog/post/foo'],
    ['../foo', '/blog/foo'],
    ['?page=2', '/blog/post/?page=2'],
  ])('trailingSlash true: %s on /blog/post fixes to %s', (link, expected) => {
    expect(fix(link, '/blog/post', true)).toBe(expected)
  })

  it('keeps the trailing slash the page path already has', () => {
    expect(fix('foo', '/blog/post/', false)).toBe('/blog/post/foo')
  })

  it('stays on the site when dot segments leave an empty segment', () => {
    // a browser keeps //evil.com/x as a path on the same host, a root relative link must not start with //
    expect(fix('..//evil.com/x', '/', false)).toBe('/evil.com/x')
  })

  it('ignores whitespace around the link, as a browser does', () => {
    expect(fix(' foo ', '/blog/post', false)).toBe('/blog/foo')
  })

  it('resolves against the root page', () => {
    expect(fix('foo', '/', false)).toBe('/foo')
    expect(fix('foo', '/', true)).toBe('/foo')
  })
})
