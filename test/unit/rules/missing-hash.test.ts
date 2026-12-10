import type { RuleTestContext } from '../../../src/runtime/types'
import { describe, expect, it } from 'vitest'
import { inspect } from '../../../src/runtime/shared/inspect'
import RuleMissingHash from '../../../src/runtime/shared/inspections/missing-hash'
import { runRule } from './util'

describe('rule missing-hash', () => {
  it('works', () => {
    const ctx = {
      link: '/about#tem',
      ids: [
        'foo',
        'bar',
        'team',
      ],
      fromPath: '/about',
    } as RuleTestContext

    expect(runRule(ctx, RuleMissingHash())).toMatchInlineSnapshot(`
      {
        "error": [
          {
            "fix": "/about#team",
            "fixDescription": "Did you mean /about#team?",
            "message": "No element with id "tem" found.",
            "name": "missing-hash",
            "scope": "error",
          },
        ],
        "fix": "/about#team",
        "link": "/about#tem",
        "passes": false,
        "textContent": undefined,
        "warning": [],
      }
    `)
  })
  it('works with #top', () => {
    const ctx = {
      link: '/about#top',
      ids: [],
      fromPath: '/about',
    } as any as RuleTestContext

    expect(runRule(ctx, RuleMissingHash())).toMatchInlineSnapshot(`
      {
        "error": [],
        "fix": "/about#top",
        "link": "/about#top",
        "passes": true,
        "textContent": undefined,
        "warning": [],
      }
    `)
  })

  it('checks same-page fragment links', () => {
    const ctx = {
      link: '#tem',
      ids: ['foo', 'team'],
      fromPath: '/about',
    } as RuleTestContext

    const result = runRule(ctx, RuleMissingHash())
    expect(result.error).toEqual([
      {
        fix: '#team',
        fixDescription: 'Did you mean #team?',
        message: 'No element with id "tem" found.',
        name: 'missing-hash',
        scope: 'error',
      },
    ])
  })

  it.each(['#team', '#top', '#', '#caf%C3%A9', '/about#caf%C3%A9'])('passes the same-page fragment link %s', (link) => {
    const ctx = {
      link,
      ids: ['team', 'café'],
      fromPath: '/about',
    } as RuleTestContext

    expect(runRule(ctx, RuleMissingHash()).passes).toBe(true)
  })

  // the build scan passes the prerendered route, which ends with a slash on a trailing slash site
  it.each([
    ['/about/#tem', '/about/'],
    ['/about#tem', '/about/'],
    ['/about/#tem', '/about'],
  ])('checks the same-page link %s on the page %s', (link, fromPath) => {
    const ctx = {
      link,
      ids: ['foo', 'team'],
      fromPath,
    } as RuleTestContext

    expect(runRule(ctx, RuleMissingHash()).error.map(e => e.name)).toEqual(['missing-hash'])
  })

  it('skips a fragment link to another page when the page path ends with a slash', () => {
    const ctx = {
      link: '/team/#tem',
      ids: ['foo'],
      fromPath: '/about/',
    } as RuleTestContext

    expect(runRule(ctx, RuleMissingHash()).passes).toBe(true)
  })

  it.each([true, false])('reports only missing-hash for same-page fragments with all rules, trailingSlash %s', (trailingSlash) => {
    const ctx = {
      ids: ['team'],
      fromPath: '/about',
      siteConfig: { url: 'https://example.com', trailingSlash },
      response: null,
    }
    expect(inspect({ ...ctx, link: '#team' })).toMatchObject({ passes: true, error: [], warning: [] })
    const missing = inspect({ ...ctx, link: '#tem' })
    expect(missing.warning).toEqual([])
    expect(missing.error!.map(e => e.name)).toEqual(['missing-hash'])
  })
})
