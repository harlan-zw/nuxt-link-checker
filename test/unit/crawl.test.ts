import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { $fetch } from 'ofetch'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crawlFetch, getLinkResponse, getResolvedLinkResponses, setLinkResponse } from '../../src/runtime/shared/crawl'
import { inspect } from '../../src/runtime/shared/inspect'
import RuleNoErrorResponse from '../../src/runtime/shared/inspections/no-error-response'
import RuleRedirects from '../../src/runtime/shared/redirects'

// the server answers by path, so each case asks for the failure it needs
const server = createServer((req, res) => {
  if (req.url === '/ok') {
    res.writeHead(200).end()
  }
  else if (req.url === '/server-error') {
    res.writeHead(500).end()
  }
  else if (req.url === '/gone') {
    res.writeHead(410).end()
  }
  else if (req.url === '/moved') {
    res.writeHead(301, { location: '/ok' }).end()
  }
  else if (req.url === '/moved-to-missing') {
    res.writeHead(308, { location: '/missing' }).end()
  }
  else if (req.url === '/no-head') {
    res.writeHead(req.method === 'HEAD' ? 405 : 200).end()
  }
  else {
    res.writeHead(404).end()
  }
})

let baseURL = ''
let refusedURL = ''

beforeAll(async () => {
  globalThis.$fetch = $fetch as any
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  // bind and release a port, so nothing listens on it
  const closed = createServer()
  await new Promise<void>(resolve => closed.listen(0, '127.0.0.1', resolve))
  refusedURL = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`
  await new Promise<void>(resolve => closed.close(() => resolve()))
})

afterAll(() => {
  server.close()
})

describe('crawlFetch', () => {
  it('returns 200 for a reachable link', async () => {
    const res = await crawlFetch('/ok', { baseURL })
    expect(res.status).toBe(200)
  })

  it('returns 404 for a missing link', async () => {
    const res = await crawlFetch('/missing', { baseURL })
    expect(res.status).toBe(404)
  })

  it('returns the real status for other HTTP errors', async () => {
    expect((await crawlFetch('/server-error', { baseURL })).status).toBe(500)
    expect((await crawlFetch('/gone', { baseURL })).status).toBe(410)
  })

  it('falls back to GET when the server rejects HEAD', async () => {
    const res = await crawlFetch('/no-head', { baseURL })
    expect(res.status).toBe(200)
  })

  it('reports a network failure as unreachable, not as 404', async () => {
    const res = await crawlFetch('/ok', { baseURL: refusedURL })
    expect(res.status).toBe(0)
    expect(res.statusText).toContain('ECONNREFUSED')
  })
})

describe('crawlFetch on a port fetch refuses to use', () => {
  it('names the cause', async () => {
    // port 9 is on the fetch spec's blocked port list, so undici fails before connecting
    const res = await crawlFetch('/ok', { baseURL: 'http://127.0.0.1:9' })
    expect(res).toMatchObject({ status: 0, statusText: 'bad port' })
  })
})

describe('no-error-response on a network failure', () => {
  it('reports an error that names the failure', async () => {
    const response = await crawlFetch('/ok', { baseURL: refusedURL })
    const result = inspect({ link: '/ok', response }, [RuleNoErrorResponse()])
    expect(result.error).toHaveLength(1)
    expect(result.error![0]!.message).toBe(`Could not reach the link (${response.statusText}).`)
  })
})

describe('crawlFetch on a redirect', () => {
  it('records the first hop and returns the final response', async () => {
    const res = await crawlFetch('/moved', { baseURL })
    expect(res).toMatchObject({ status: 200, redirect: { status: 301, location: '/ok' } })
  })

  it('stops at the first hop when followRedirects is false', async () => {
    const res = await crawlFetch('/moved', { baseURL, followRedirects: false })
    expect(res).toMatchObject({ status: 301, redirect: { status: 301, location: '/ok' } })
  })

  it('reports the redirect and the broken target without suggesting the missing target', async () => {
    const response = await crawlFetch('/moved-to-missing', { baseURL })
    const result = inspect({ link: '/moved-to-missing', response }, [RuleNoErrorResponse(), RuleRedirects()])
    expect(result.error!.map(e => e.message)).toEqual(['Should not respond with status code 404 (Not Found).'])
    expect(result.warning!.map(w => ({ name: w.name, fix: w.fix }))).toEqual([{ name: 'redirects', fix: undefined }])
  })
})

describe('getLinkResponse on a document-relative link', () => {
  async function resolvedPath(link: string, fromPath: string, trailingSlash?: boolean) {
    const paths: string[] = []
    await getLinkResponse({ link, fromPath, trailingSlash, baseURL, isInStorage: (path) => {
      paths.push(path)
      return true
    } })
    return paths
  }

  it('resolves the link against the page, not the site root', async () => {
    expect(await resolvedPath('sibling', '/blog/post')).toEqual(['/blog/sibling'])
    expect(await resolvedPath('../parent', '/blog/post')).toEqual(['/parent'])
  })

  it('resolves against the directory of a page with a trailing slash', async () => {
    expect(await resolvedPath('child', '/docs/intro', true)).toEqual(['/docs/intro/child'])
  })
})

describe('getLinkResponse on own-site absolute links', () => {
  it('fetches own-site absolute links locally even when fetchRemoteUrls is false', async () => {
    const missing = await getLinkResponse({
      link: 'https://mysite.com/missing-own-site',
      siteUrl: 'https://mysite.com',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(missing?.status).toBe(404)

    const ok = await getLinkResponse({
      link: 'https://mysite.com/ok#section',
      siteUrl: 'https://mysite.com',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(ok?.status).toBe(200)
  })

  it.each([
    ['www to apex', 'https://www.mysite.com/missing-www', 'https://mysite.com'],
    ['apex to www', 'http://mysite.com/missing-apex', 'https://www.mysite.com/'],
    ['uppercase host', 'HTTPS://WWW.MYSITE.COM/missing-upper', 'https://mysite.com'],
    ['protocol-relative', '//mysite.com/missing-proto-rel', 'https://mysite.com'],
    ['protocol-relative www', '//www.mysite.com/missing-proto-www', 'https://mysite.com'],
  ])('matches own-site host (%s) and checks locally', async (_label, link, siteUrl) => {
    const res = await getLinkResponse({
      link,
      siteUrl,
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(res?.status).toBe(404)
  })

  it('preserves query strings and checks storage for own-site links', async () => {
    const storagePaths: string[] = []
    const asset = await getLinkResponse({
      link: 'https://mysite.com/files/doc.pdf?v=2',
      siteUrl: 'https://mysite.com',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: (path) => {
        storagePaths.push(path)
        return path === '/files/doc.pdf?v=2'
      },
    })
    expect(storagePaths).toEqual(['/files/doc.pdf?v=2'])
    expect(asset?.status).toBe(200)

    const rootPaths: string[] = []
    const root = await getLinkResponse({
      link: 'https://mysite.com',
      siteUrl: 'https://mysite.com',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: (path) => {
        rootPaths.push(path)
        return path === '/'
      },
    })
    expect(rootPaths).toEqual(['/'])
    expect(root?.status).toBe(200)
  })

  it.each([
    'https://other.com/missing-ext',
    'https:/other.com/missing-single-slash-ext',
    'https://blog.mysite.com/missing-sub',
    'https://mysite.com.evil.com/missing-spoof',
  ])('still mocks external link %s as 200 without calling fetch when fetchRemoteUrls is false', async (link) => {
    let called = false
    const res = await getLinkResponse({
      link,
      siteUrl: 'https://mysite.com',
      baseURL,
      fetchRemoteUrls: false,
      fetch: Object.assign(async () => {
        called = true
        throw new Error('fetch should not be called for remote URLs when fetchRemoteUrls is false')
      }, { raw: async () => {
        called = true
        throw new Error('fetch.raw should not be called for remote URLs when fetchRemoteUrls is false')
      } }) as any,
      isInStorage: () => false,
    })
    expect(called).toBe(false)
    expect(res?.status).toBe(200)
  })

  it('normalizes parent path segments on own-site URLs before storage checks', async () => {
    const storagePaths: string[] = []
    await getLinkResponse({
      link: 'https://mysite.com/../../package.json',
      siteUrl: 'https://mysite.com',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: (path) => {
        storagePaths.push(path)
        return false
      },
    })
    expect(storagePaths).toEqual(['/package.json'])
  })

  it('maps own-site links to prerendered app routes only within appBaseURL', async () => {
    setLinkResponse('/app-guide', Promise.resolve({ status: 200, statusText: 'OK', headers: { 'X-Prerendered': '1' } }))

    const inBase = await getLinkResponse({
      link: 'https://mysite.com/docs/app-guide',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(inBase?.status).toBe(200)
    expect(inBase?.headers).toMatchObject({ 'X-Prerendered': '1' })

    const outsideBase = await getLinkResponse({
      link: 'https://mysite.com/app-guide',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(outsideBase?.status).toBe(404)

    const relativeInBase = await getLinkResponse({
      link: 'app-guide',
      fromPath: '/',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(relativeInBase?.status).toBe(200)
    expect(relativeInBase?.headers).toMatchObject({ 'X-Prerendered': '1' })

    const prefixedStoragePaths: string[] = []
    await getLinkResponse({
      link: 'sibling',
      fromPath: '/docs/chapter',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: (path) => {
        prefixedStoragePaths.push(path)
        return true
      },
    })
    expect(prefixedStoragePaths).toEqual(['/docs/sibling'])

    const dotNormalized = await getLinkResponse({
      link: '/tmp/../docs/app-guide',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(dotNormalized?.status).toBe(200)
    expect(dotNormalized?.headers).toMatchObject({ 'X-Prerendered': '1' })

    const encodedDotNormalized = await getLinkResponse({
      link: '/tmp/%2e%2e/docs/app-guide',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(encodedDotNormalized?.status).toBe(200)
    expect(encodedDotNormalized?.headers).toMatchObject({ 'X-Prerendered': '1' })

    const doubleSlashDot = await getLinkResponse({
      link: '/tmp/..//docs/app-guide',
      appBaseURL: '/docs/',
      baseURL,
      fetchRemoteUrls: false,
      isInStorage: () => false,
    })
    expect(doubleSlashDot?.status).toBe(404)
  })

  it('preserves reserved percent-escapes and distinct query cache keys across local and external fetches', async () => {
    const requestedUrls: string[] = []
    const spyFetch = Object.assign(async () => ({}), {
      raw: async (url: string) => {
        requestedUrls.push(url)
        return { status: url.includes('%2526') ? 404 : 200, statusText: 'OK', headers: {} }
      },
    }) as any

    const inBaseEncoded = await getLinkResponse({
      link: 'https://mysite.com/docs/search?q=a%26b',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const inBaseDoubleEncoded = await getLinkResponse({
      link: 'https://mysite.com/docs/search?q=a%2526b',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const outBaseEncoded = await getLinkResponse({
      link: 'https://mysite.com/outside-search?q=a%26b',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const outBaseDoubleEncoded = await getLinkResponse({
      link: 'https://mysite.com/outside-search?q=a%2526b',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const externalDoubleEncoded = await getLinkResponse({
      link: 'https://other.com/search?q=a%2526b',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: true,
      fetch: spyFetch,
      isInStorage: () => false,
    })

    expect(inBaseEncoded?.status).toBe(200)
    expect(inBaseDoubleEncoded?.status).toBe(404)
    expect(outBaseEncoded?.status).toBe(200)
    expect(outBaseDoubleEncoded?.status).toBe(404)
    expect(externalDoubleEncoded?.status).toBe(404)
    expect(requestedUrls).toEqual([
      '/docs/search?q=a%26b',
      '/docs/search?q=a%2526b',
      '/outside-search?q=a%26b',
      '/outside-search?q=a%2526b',
      'https://other.com/search?q=a%2526b',
    ])

    // pathname escapes (%2F vs %252F) also keep distinct cache keys, and outside-base fetches appear in debug output
    const pathEncoded = await getLinkResponse({
      link: 'https://mysite.com/docs/file%2Fname',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const pathDoubleEncoded = await getLinkResponse({
      link: 'https://mysite.com/docs/file%252Fname',
      siteUrl: 'https://mysite.com',
      appBaseURL: '/docs/',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(pathEncoded?.status).toBe(200)
    expect(pathDoubleEncoded?.status).toBe(200)
    expect(requestedUrls).toContain('/docs/file%2Fname')
    expect(requestedUrls).toContain('/docs/file%252Fname')

    const resolved = await getResolvedLinkResponses()
    expect(resolved['/outside-search?q=a%26b']?.status).toBe(200)
  })

  it.each([false, undefined])('does not follow external redirect hops from own-site links when fetchRemoteUrls is %s', async (fetchRemoteUrls) => {
    const redirectCalls: { url: string, redirect?: string }[] = []
    const spyFetch = Object.assign(async () => ({}), {
      raw: async (url: string, opts: { redirect?: string }) => {
        redirectCalls.push({ url, redirect: opts.redirect })
        if (opts.redirect === 'follow')
          throw new Error('should not follow external redirect when fetchRemoteUrls is disabled')
        return { status: 302, statusText: 'Found', headers: { location: 'https://external.example/landing' } }
      },
    }) as any

    const path = fetchRemoteUrls === false ? '/redirect-external-false' : '/redirect-external-undefined'
    const res = await getLinkResponse({
      link: `https://mysite.com${path}`,
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(res).toMatchObject({
      status: 302,
      redirect: { status: 302, location: 'https://external.example/landing' },
    })
    expect(redirectCalls).toEqual([{ url: path, redirect: 'manual' }])
  })

  it('isolates cached responses by fetch baseURL so live 404s do not poison local prerender probes', async () => {
    const spyFetch = Object.assign(async () => ({}), {
      raw: async (_url: string, opts: { baseURL?: string }) => {
        if (opts.baseURL === 'https://mysite.com')
          return { status: 404, statusText: 'Not Found', headers: {} }
        return { status: 200, statusText: 'OK', headers: {} }
      },
    }) as any

    const liveRes = await getLinkResponse({
      link: '/live-vs-local-about',
      baseURL: 'https://mysite.com',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const localRes = await getLinkResponse({
      link: 'https://mysite.com/live-vs-local-about',
      baseURL: undefined,
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })

    expect(liveRes?.status).toBe(404)
    expect(localRes?.status).toBe(200)

    const resolved = await getResolvedLinkResponses()
    expect(resolved['https://mysite.com/live-vs-local-about']?.status).toBe(404)
    expect(resolved['/live-vs-local-about']?.status).toBe(200)
  })

  it('follows canonical own-site redirects on live probes without false loop detection and shares one deadline', async () => {
    const requested: string[] = []
    const spyFetch = Object.assign(async () => ({}), {
      raw: async (url: string, opts: { baseURL?: string, signal?: AbortSignal }) => {
        const fullUrl = url.startsWith('http') ? url : `${opts.baseURL || ''}${url}`
        requested.push(fullUrl)
        if (fullUrl === 'https://mysite.com/canonical-about')
          return { status: 301, statusText: 'Moved Permanently', headers: { location: 'https://www.mysite.com/canonical-about' } }
        if (fullUrl === 'https://www.mysite.com/canonical-about')
          return { status: 200, statusText: 'OK', headers: {} }
        if (fullUrl === 'https://mysite.com/canon-loop')
          return { status: 301, statusText: 'Moved Permanently', headers: { location: 'https://www.mysite.com/canon-loop' } }
        if (fullUrl === 'https://www.mysite.com/canon-loop')
          return { status: 301, statusText: 'Moved Permanently', headers: { location: 'https://mysite.com/canon-loop' } }
        if (fullUrl === '/local-canon')
          return { status: 301, statusText: 'Moved Permanently', headers: { location: 'https://www.mysite.com/local-canon' } }
        if (fullUrl === '/slow-1' || fullUrl === '/slow-2' || fullUrl === '/slow-3') {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 45)
            opts.signal?.addEventListener('abort', () => {
              clearTimeout(timer)
              const err = new Error('aborted')
              err.name = 'AbortError'
              reject(err)
            }, { once: true })
          })
          if (fullUrl === '/slow-1')
            return { status: 302, statusText: 'Found', headers: { location: '/slow-2' } }
          if (fullUrl === '/slow-2')
            return { status: 302, statusText: 'Found', headers: { location: '/slow-3' } }
          return { status: 200, statusText: 'OK', headers: {} }
        }
        return { status: 404, statusText: 'Not Found', headers: {} }
      },
    }) as any

    const canonical = await getLinkResponse({
      link: '/canonical-about',
      baseURL: 'https://mysite.com',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(canonical).toMatchObject({
      status: 200,
      redirect: { status: 301, location: 'https://www.mysite.com/canonical-about' },
    })
    expect(requested.slice(0, 2)).toEqual([
      'https://mysite.com/canonical-about',
      'https://www.mysite.com/canonical-about',
    ])

    const crossHostLoop = await getLinkResponse({
      link: '/canon-loop',
      baseURL: 'https://mysite.com',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(crossHostLoop).toMatchObject({
      status: 0,
      statusText: 'Redirect loop',
      redirect: { status: 301, location: 'https://www.mysite.com/canon-loop' },
    })

    const localCanon = await getLinkResponse({
      link: 'https://mysite.com/local-canon',
      baseURL: undefined,
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(localCanon).toMatchObject({
      status: 301,
      redirect: { status: 301, location: 'https://www.mysite.com/local-canon' },
    })

    const slowChain = await crawlFetch('/slow-1', {
      timeout: 80,
      fetch: spyFetch,
      followExternalRedirects: false,
      siteUrl: 'https://mysite.com',
    })
    expect(slowChain.status).toBe(408)
  })

  it('stops multi-hop own-site redirect chains before external hops and detects local redirect loops', async () => {
    const requestedUrls: string[] = []
    const spyFetch = Object.assign(async () => ({}), {
      raw: async (url: string, opts: { redirect?: string }) => {
        requestedUrls.push(url)
        if (opts.redirect === 'follow')
          throw new Error('should not delegate to follow mode when followExternalRedirects is false')
        if (url === '/multi-hop-start')
          return { status: 302, statusText: 'Found', headers: { location: '/multi-hop-middle' } }
        if (url === '/multi-hop-middle')
          return { status: 302, statusText: 'Found', headers: { location: 'https://external.invalid/secret' } }
        if (url === '/local-chain-start')
          return { status: 302, statusText: 'Found', headers: { location: '/local-chain-middle' } }
        if (url === '/local-chain-middle')
          return { status: 301, statusText: 'Moved Permanently', headers: { location: '/local-chain-final' } }
        if (url === '/local-chain-final')
          return { status: 200, statusText: 'OK', headers: {} }
        if (url === '/loop-a')
          return { status: 302, statusText: 'Found', headers: { location: '/loop-b' } }
        if (url === '/loop-b')
          return { status: 302, statusText: 'Found', headers: { location: '/loop-a' } }
        return { status: 404, statusText: 'Not Found', headers: {} }
      },
    }) as any

    const externalStop = await getLinkResponse({
      link: 'https://mysite.com/multi-hop-start',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(externalStop).toMatchObject({
      status: 302,
      redirect: { status: 302, location: '/multi-hop-middle' },
    })
    expect(requestedUrls).toEqual(['/multi-hop-start', '/multi-hop-middle'])

    const localChain = await getLinkResponse({
      link: 'https://mysite.com/local-chain-start',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(localChain).toMatchObject({
      status: 200,
      redirect: { status: 302, location: '/local-chain-middle' },
    })

    const loopRes = await getLinkResponse({
      link: 'https://mysite.com/loop-a',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(loopRes).toMatchObject({
      status: 0,
      statusText: 'Redirect loop',
      redirect: { status: 302, location: '/loop-b' },
    })
  })

  it('keeps prerendered routes distinct from outside-base responses in getResolvedLinkResponses', async () => {
    setLinkResponse('/debug-collision-page', Promise.resolve({
      status: 200,
      statusText: 'OK',
      headers: { 'Content-Type': 'text/html' },
    }))
    const spyFetch = Object.assign(async () => ({}), {
      raw: async () => ({ status: 404, statusText: 'Not Found', headers: {} }),
    }) as any

    await getLinkResponse({
      link: '/debug-collision-page',
      appBaseURL: '/docs/',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })

    const resolved = await getResolvedLinkResponses('/docs/')
    expect(resolved['/docs/debug-collision-page']?.status).toBe(200)
    expect(resolved['/debug-collision-page']?.status).toBe(404)
  })

  it('does not offer unsafe redirect targets as source fixes and redacts sensitive headers in debug output', async () => {
    const spyFetch = Object.assign(async () => ({}), {
      raw: async (url: string) => {
        if (url === '/redirect-js')
          return { status: 302, statusText: 'Found', headers: { 'location': 'javascript:alert(1)', 'set-cookie': 'session=secret', 'authorization': 'Bearer tok' } }
        if (url === '/redirect-quote')
          return { status: 302, statusText: 'Found', headers: { location: '/safe" onclick="alert(1)' } }
        if (url === '/redirect-port')
          return { status: 302, statusText: 'Found', headers: { location: 'https://mysite.com:8443/internal' } }
        return { status: 200, statusText: 'OK', headers: {} }
      },
    }) as any

    const jsRes = await getLinkResponse({
      link: 'https://mysite.com/redirect-js',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    expect(jsRes?.status).toBe(302)
    const jsInspection = inspect({ link: '/redirect-js', response: jsRes! }, [RuleRedirects()])
    expect(jsInspection.warning).toHaveLength(1)
    expect(jsInspection.warning![0]!.fix).toBeUndefined()

    const quoteRes = await getLinkResponse({
      link: 'https://mysite.com/redirect-quote',
      siteUrl: 'https://mysite.com',
      fetchRemoteUrls: false,
      fetch: spyFetch,
      isInStorage: () => false,
    })
    const quoteInspection = inspect({ link: '/redirect-quote', response: quoteRes! }, [RuleRedirects()])
    expect(quoteInspection.warning).toHaveLength(1)
    expect(quoteInspection.warning![0]!.fix).toBeUndefined()

    const resolved = await getResolvedLinkResponses()
    expect(resolved['/redirect-js']?.headers?.['set-cookie']).toBeUndefined()
    expect(resolved['/redirect-js']?.headers?.authorization).toBeUndefined()
    expect(resolved['/redirect-js']?.headers?.location).toBe('javascript:alert(1)')

    // live probe must not follow a redirect to a different port on the same hostname
    const portRes = await crawlFetch('/redirect-port', {
      baseURL: 'https://mysite.com',
      siteUrl: 'https://mysite.com',
      followExternalRedirects: false,
      fetch: spyFetch,
    })
    expect(portRes).toMatchObject({
      status: 302,
      redirect: { status: 302, location: 'https://mysite.com:8443/internal' },
    })
  })
})
