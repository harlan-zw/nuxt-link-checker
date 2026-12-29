import { readFile } from 'node:fs/promises'
import { buildNuxt, createResolver, loadNuxt } from '@nuxt/kit'
import { describe, expect, it } from 'vitest'

const { resolve } = createResolver(import.meta.url)
const rootDir = resolve('../fixtures/build-scan')

describe('build scan', () => {
  it('inspects every link a prerendered page renders', async () => {
    const nuxt = await loadNuxt({
      rootDir,
      overrides: {
        nitro: { preset: 'static', prerender: { routes: ['/', '/about'] } },
      },
    })
    await buildNuxt(nuxt)

    const report = JSON.parse(await readFile(resolve(rootDir, '.output/link-checker-report.json'), 'utf8'))
    const links = report.flatMap((page: any) => page.reports.map((r: any) => ({
      link: r.link,
      issues: [...r.error, ...r.warning].map((i: any) => i.name),
    })))

    // an anchor without href reaches the no-missing-href rule
    expect(links).toContainEqual({ link: '', issues: ['no-missing-href'] })
    // a link teleported to <body> renders outside #__nuxt and is still inspected
    expect(links.find((l: any) => l.link === '/About')?.issues).toContain('no-uppercase-chars')

    // public/demo/index.html loads style.css relatively, so only /demo/ renders it correctly
    // the report lists only links with issues
    expect(links.find((l: any) => l.link === '/demo/')).toBeUndefined()
    expect(links).toContainEqual({ link: '/demo', issues: ['trailing-slash'] })
    // files/report.html is served at /files/report.html by nitro.publicAssets, not from public/
    expect(links.find((l: any) => l.link === '/files/report.html')).toBeUndefined()
    // Nitro ignores the query, decodes the path, and serves the index of a directory
    for (const link of ['/files/report.html?v=1', '/files/q%26a.html', '/files/guide'])
      expect(links.find((l: any) => l.link === link)).toBeUndefined()
    expect(links).toContainEqual({ link: '/files/missing.html', issues: ['no-error-response'] })
    // a malformed percent-encoding cannot be decoded, the link must still be reported, not dropped
    expect(links).toContainEqual({ link: '/50%off', issues: ['no-error-response'] })

    const markdown = await readFile(resolve(rootDir, '.output/link-checker-report.md'), 'utf8')
    expect(markdown).toContain('**Pages checked:** 3')
  })

  it('says so when a build prerenders no pages', async () => {
    const nuxt = await loadNuxt({
      rootDir,
      overrides: {
        nitro: { preset: 'node-server' },
      },
    })
    const logs: string[] = []
    nuxt.hook('nitro:build:before', (nitro) => {
      const info = nitro.logger.info.bind(nitro.logger)
      nitro.logger.info = ((...args: unknown[]) => {
        logs.push(args.map(String).join(' '))
        return info(...args)
      }) as typeof nitro.logger.info
    })
    await buildNuxt(nuxt)

    expect(logs.some(line => line.includes('Nuxt Link Checker scanned no pages'))).toBe(true)
  })

  it('handles malformed percent-encoded routes in prerender:generate', async () => {
    const nuxt = await loadNuxt({
      rootDir,
      overrides: {
        nitro: { preset: 'node-server' },
      },
    })
    let handled = false
    nuxt.hook('nitro:build:before', async (nitro) => {
      await nitro.hooks.callHook('prerender:generate', {
        route: '/50%off',
        error: { statusCode: 404, statusMessage: 'Not Found' },
      } as any)
      handled = true
    })
    await buildNuxt(nuxt)

    expect(handled).toBe(true)
  })

  it('checks own-site absolute links locally against the prerender app instead of hitting live site.url', async () => {
    const ownSiteRootDir = resolve('../fixtures/prerender-own-site')
    const nuxt = await loadNuxt({
      rootDir: ownSiteRootDir,
    })
    await buildNuxt(nuxt)

    const report = JSON.parse(await readFile(resolve(ownSiteRootDir, '.output/link-checker-report.json'), 'utf8'))
    const ownSiteReports = report.find((page: any) => page.route === '/')?.reports ?? []

    // /about was NOT prerendered (crawlLinks: false), so local Nitro app check must find it as 200 (only absolute-site-urls warning)
    const validLink = ownSiteReports.find((r: any) => r.link === 'https://example.invalid/about')
    expect(validLink?.error ?? []).toEqual([])
    expect(validLink?.warning?.map((w: any) => w.name)).toContain('absolute-site-urls')

    // /missing-own-site must report HTTP 404 from local Nitro app, NOT status 0 / ENOTFOUND from hitting example.invalid over the network
    const missingLink = ownSiteReports.find((r: any) => r.link === 'https://example.invalid/missing-own-site')
    expect(missingLink?.error?.map((e: any) => e.message)).toEqual([
      expect.stringContaining('status code 404'),
    ])
  })
})
