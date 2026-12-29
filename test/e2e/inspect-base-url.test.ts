import { createResolver } from '@nuxt/kit'
import { setup, url } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'

const { resolve } = createResolver(import.meta.url)

describe('development inspection beneath an app base URL', async () => {
  await setup({ rootDir: resolve('../fixtures/inspect-base-url'), dev: true })

  it('accepts a deployed page link and reports a real missing page', async () => {
    const origin = url('/')
    const page = await fetch(new URL('/site/about', origin))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Deployed inspection target')

    const response = await fetch(new URL('/site/__link-checker__/inspect', origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: '/about',
        ids: [],
        tasks: ['/site/about', '/site/missing'].map(link => ({ link, textContent: 'Destination page', paths: [] })),
      }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({ link: '/site/about', passes: true, error: [] }),
      expect.objectContaining({
        link: '/site/missing',
        passes: false,
        error: expect.arrayContaining([expect.objectContaining({ name: 'no-error-response', message: expect.stringContaining('404') })]),
      }),
    ])
  })

  it('checks own-site absolute links locally when fetchRemoteUrls is false', async () => {
    const origin = url('/')
    const ownMissing = new URL('/site/missing', origin).href
    const ownValid = new URL('/site/about', origin).href
    const ownOutsideBase = new URL('/about', origin).href

    const response = await fetch(new URL('/site/__link-checker__/inspect', origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: '/about',
        ids: [],
        tasks: [ownValid, ownMissing, ownOutsideBase].map(link => ({ link, textContent: 'Destination page', paths: [] })),
      }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({
        link: ownValid,
        error: [],
        warning: expect.arrayContaining([expect.objectContaining({ name: 'absolute-site-urls' })]),
      }),
      expect.objectContaining({
        link: ownMissing,
        passes: false,
        error: expect.arrayContaining([expect.objectContaining({ name: 'no-error-response', message: expect.stringContaining('404') })]),
        warning: expect.arrayContaining([expect.objectContaining({ name: 'absolute-site-urls' })]),
      }),
      expect.objectContaining({
        link: ownOutsideBase,
        passes: false,
        error: expect.arrayContaining([expect.objectContaining({ name: 'no-error-response', message: expect.stringContaining('404') })]),
        warning: expect.arrayContaining([expect.objectContaining({ name: 'absolute-site-urls' })]),
      }),
    ])
  })

  it('resolves document-relative links and their fixes against the public base URL in DevTools', async () => {
    const origin = url('/')
    const response = await fetch(new URL('/site/__link-checker__/inspect', origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: '/',
        ids: [],
        tasks: [{ link: 'about', textContent: 'About page', paths: [] }],
      }),
    })

    expect(response.status).toBe(200)
    const [result] = await response.json()
    expect(result).toEqual(expect.objectContaining({
      link: 'about',
      fix: '/site/about',
      error: [],
      warning: expect.arrayContaining([expect.objectContaining({
        name: 'no-baseless',
        fix: '/site/about',
      })]),
    }))

    // applying the proposed fix must produce a valid link under the app base URL
    const fixedResponse = await fetch(new URL('/site/__link-checker__/inspect', origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: '/',
        ids: [],
        tasks: [{ link: result.fix, textContent: 'About page', paths: [] }],
      }),
    })
    expect(fixedResponse.status).toBe(200)
    expect(await fixedResponse.json()).toEqual([
      expect.objectContaining({ link: '/site/about', passes: true, error: [] }),
    ])
  })

  it('suggests base-prefixed pageSearch fixes for broken links under a non-root app base URL', async () => {
    const origin = url('/')
    const response = await fetch(new URL('/site/__link-checker__/inspect', origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: '/',
        ids: [],
        tasks: [{ link: '/site/abot', textContent: 'About typo', paths: [] }],
      }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({
        link: '/site/abot',
        fix: '/site/about',
        error: expect.arrayContaining([expect.objectContaining({
          name: 'no-error-response',
          fix: '/site/about',
        })]),
      }),
    ])
  })
})
