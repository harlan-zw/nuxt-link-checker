import type { NuxtPage } from '@nuxt/schema'
import type { CreateStorageOptions } from 'unstorage'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  addPlugin,
  addServerHandler,
  addServerTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import { normalizeLocales, resolveI18nModule } from 'nuxtseo-shared/i18n'
import { getNuxtModuleOptions, resolveContentProvider, setupContentRuntime, setupNitroRuntimeCompatibility, setupRuntimeAliases, useModuleLogger } from 'nuxtseo-shared/kit'
import { $fetch } from 'ofetch'
import { join, resolve as resolvePath } from 'pathe'
import { setupDevToolsUI } from './devtools.ts'
import { prerender } from './prerender.ts'
import { crawlFetch } from './runtime/shared/crawl.ts'
import { serializeFilters } from './runtime/shared/sharedUtils.ts'
import { collectPageFiles, convertNuxtPagesToPaths, findRemovedOptions } from './util.ts'

export interface ModuleOptions {
  /**
   * Whether the build should fail when a 404 is encountered.
   */
  failOnError: boolean
  /**
   * Skip specific inspections from running.
   */
  skipInspections: string[]
  /**
   * The timeout for fetching a URL.
   *
   * @default 10000
   */
  fetchTimeout: number
  /**
   * Links to ignore when running inspections.
   *
   * Supports:
   * - Exact matches: `/about`
   * - Wildcards: `/admin/**`, `/api/*`
   * - RegExp patterns: `/^\\/blog\\/\\d+$/`
   *
   * Uses radix3 route matching for string patterns.
   *
   * @example
   * ```ts
   * excludeLinks: [
   *   '/admin/**',        // Exclude all admin routes
   *   '/api/*',           // Exclude direct /api children
   *   /^\/blog\/\d+$/,    // Exclude blog posts using regex
   *   /^https:\/\/example\.com(?:[/?#]|$)/,  // Exclude an external domain (wildcards do not match full URLs)
   * ]
   * ```
   */
  excludeLinks: (string | RegExp)[]
  /**
   * Generate a report after the build scan of prerendered pages.
   */
  report?: {
    /**
     * Whether to output a HTML report.
     */
    html?: boolean
    /**
     * Whether to output a Markdown report.
     */
    markdown?: boolean
    /**
     * Whether to output a JSON report.
     */
    json?: boolean
    /**
     * Where to store the files.
     *
     * Either provide a path relative to the nuxt root or an object with options for `unstorage`.
     *
     * By default, they'll be in your .output directory.
     */
    storage?: string | CreateStorageOptions
    /**
     * Whether to publish the reports with the build.
     *
     * By default, will output files at `.output/public/__link-checker__/link-checker-report.<format>`.
     */
    publish?: boolean
  }
  /**
   * Has no effect. Live Inspections start when you open the Link Checker tab in Nuxt DevTools.
   * To hide or show them, use the Hide Inspections button in that tab. The browser keeps your choice.
   *
   * @deprecated Use the Hide Inspections button in the Link Checker DevTools tab.
   */
  showLiveInspections: boolean
  /**
   * Whether to run the module on `nuxt build` or `nuxt generate`.
   */
  runOnBuild: boolean
  /**
   * Should remote URLs be fetched.
   *
   * @default false
   */
  fetchRemoteUrls: boolean
  /**
   * Has no effect. Link Checker reads link sources from Nuxt Content page collections without it.
   */
  strictNuxtContentPaths: boolean
  /**
   * Whether the module is enabled.
   *
   * @default true
   */
  enabled: boolean
  /**
   * Pages to exclude from link checking entirely.
   *
   * When a page matches, none of its links will be inspected.
   *
   * Supports the same pattern types as `excludeLinks`:
   * - Exact matches: `/about`
   * - Wildcards: `/admin/**`
   * - RegExp patterns: `/^\/blog\/\d+$/`
   *
   * @default []
   */
  excludePages: (string | RegExp)[]
  /**
   * Report prerendered pages with no inbound internal links during full prerender builds.
   *
   * @default true
   */
  reportOrphans: boolean
  /**
   * Display debug information.
   *
   * @default false
   */
  debug: boolean
}

export interface ModuleHooks {
}

const excludeUnderscorePathsRe = /^\/_/
const excludeLlmsTxtRe = /^\/llms(-[\w-]+)?\.txt$/

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-link-checker',
    compatibility: {
      nuxt: '^4.6.0 || ^5.0.0-0',
    },
    configKey: 'linkChecker',
  },
  moduleDependencies: {
    // Keep package-relative resolution until the minimum Nuxt version includes this fix:
    // https://github.com/nuxt/nuxt/pull/36542
    [fileURLToPath(import.meta.resolve('nuxt-site-config'))]: {
      version: '>=5.0.0',
    },
    '@harlan-zw/comark-content': {
      version: '>=0.1.2',
      optional: true,
    },
    '@nuxt/content': {
      version: '>=3.6.0',
      optional: true,
    },
    '@nuxtjs/sitemap': {
      version: '>=9.0.0',
      optional: true,
    },
  },
  defaults() {
    return {
      strictNuxtContentPaths: false,
      fetchRemoteUrls: false,
      runOnBuild: true,
      reportOrphans: true,
      debug: false,
      showLiveInspections: false,
      enabled: true,
      fetchTimeout: 10000,
      failOnError: false,
      excludeLinks: [
        excludeUnderscorePathsRe,
        excludeLlmsTxtRe,
      ],
      excludePages: [],
      skipInspections: [],
    }
  },
  async setup(config, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useModuleLogger('nuxt-link-checker', config, nuxt)
    const { name, version } = JSON.parse(await readFile(resolve('../package.json'), 'utf8')) as { name: string, version: string }
    if (config.enabled === false) {
      logger.debug(`The ${name} module is disabled, skipping setup.`)
      return
    }
    for (const message of findRemovedOptions(config as unknown as Record<string, unknown>))
      logger.warn(message)
    setupNitroRuntimeCompatibility(nuxt)
    setupRuntimeAliases({ namespace: '#link-checker', app: resolve('./runtime/app'), server: resolve('./runtime/server') }, nuxt)

    // Resolve i18n locale codes so we can expand compacted `/:locale(en|fr)/...` routes
    // (nuxt-i18n-micro / @nuxtjs/i18n experimental compactRoutes) into per-locale paths.
    let i18nLocales: string[] = []
    const i18nModule = resolveI18nModule()
    if (i18nModule) {
      const i18nConfig = await getNuxtModuleOptions(i18nModule.module)
      i18nLocales = normalizeLocales(i18nConfig as any).map(l => l.code)
    }

    if (!nuxt.options._prepare && config.fetchRemoteUrls) {
      // crawlFetch turns request failures into a status; this catch covers a missing global $fetch,
      // and the warning below tells the user that remote checks are off
      const { status } = await crawlFetch('https://nuxtseo.com/robots.txt', { timeout: 400 }).catch(() => ({ status: 0 }))
      config.fetchRemoteUrls = status >= 200 && status < 400
      if (!config.fetchRemoteUrls)
        logger.warn('Remote URL fetching is disabled because you appear to be offline. Set `fetchRemoteUrls: false` to avoid this warning.')
    }

    const hasSitemapModule = hasNuxtModule('@nuxtjs/sitemap')
      //  @ts-expect-error runtime
      && nuxt.options.sitemap?.enabled !== false

    const isDevToolsEnabled = typeof nuxt.options.devtools === 'boolean' ? nuxt.options.devtools : nuxt.options.devtools.enabled
    if (nuxt.options.dev && isDevToolsEnabled !== false) {
      addPlugin({
        src: resolve('./runtime/app/plugins/ui.client'),
        mode: 'client',
      })
      addServerHandler({
        route: '/__link-checker__/inspect',
        handler: resolve('./runtime/server/routes/__link-checker__/inspect'),
      })
      addServerHandler({
        route: '/__link-checker__/links',
        handler: resolve('./runtime/server/routes/__link-checker__/links'),
      })
      addServerHandler({
        route: '/__link-checker__/debug.json',
        handler: resolve('./runtime/server/routes/__link-checker__/debug'),
      })
      const pages: NuxtPage[] = []
      nuxt.hooks.hook('pages:resolved', (resolved) => {
        pages.unshift(...resolved)
      })
      addServerTemplate({
        filename: '#nuxt-link-checker-sitemap/pages.mjs',
        getContents: async () => `export default ${JSON.stringify(convertNuxtPagesToPaths(pages, { locales: i18nLocales }), null, 2)}`,
      })
      // the app source files that DevTools may show link previews from, the inspect route reads no other client paths
      const componentFiles = new Set<string>()
      const appFiles = new Set<string>()
      nuxt.hooks.hook('components:extend', (components) => {
        componentFiles.clear()
        components.forEach(component => componentFiles.add(component.filePath))
      })
      nuxt.hooks.hook('app:resolve', (app) => {
        appFiles.clear()
        ;[app.mainComponent, app.rootComponent, app.errorComponent, ...Object.values(app.layouts).map(layout => layout.file)]
          .forEach(file => file && appFiles.add(file))
      })
      addServerTemplate({
        filename: '#nuxt-link-checker/source-files.mjs',
        getContents: async () => `export default ${JSON.stringify([...new Set([...componentFiles, ...appFiles, ...collectPageFiles(pages)])])}`,
      })
      nuxt.options.nitro.alias = nuxt.options.nitro.alias || {}
      const contentProvider = await resolveContentProvider(nuxt)
      setupContentRuntime(contentProvider, nuxt)
      const contentProviderPath = contentProvider._tag === 'None'
        ? './runtime/server/providers/noop'
        : './runtime/server/providers/content'
      nuxt.options.nitro.alias['#link-checker/content-provider'] = resolve(contentProviderPath)
      nuxt.options.alias['#link-checker'] = resolve('./runtime')
      nuxt.options.runtimeConfig.public['nuxt-link-checker'] = {
        version,
        hasSitemapModule,
        rootDir: nuxt.options.rootDir,
        publicDir: resolvePath(nuxt.options.rootDir, nuxt.options.dir.public),
        excludeLinks: serializeFilters(config.excludeLinks, 'nuxt-link-checker'),
        excludePages: serializeFilters(config.excludePages, 'nuxt-link-checker'),
        skipInspections: config.skipInspections,
        fetchTimeout: config.fetchTimeout,
        showLiveInspections: config.showLiveInspections,
        fetchRemoteUrls: config.fetchRemoteUrls,
      }
      setupDevToolsUI(config, resolve, i18nLocales)
    }

    // Collect route-to-file mapping for console output (#43)
    const routeFileMap: Record<string, string> = {}
    nuxt.hooks.hook('pages:resolved', (resolved) => {
      for (const entry of convertNuxtPagesToPaths(resolved, { locales: i18nLocales })) {
        if (entry.file)
          routeFileMap[entry.link] = entry.file
      }
    })

    // ESLint integration: write route data for eslint rules
    const routesDir = join(nuxt.options.buildDir, 'link-checker')
    const routesPath = join(routesDir, 'routes.json')
    let staticRoutes: string[] = []
    let dynamicRoutes: string[] = []
    let sitemap = false

    const writeRoutesFile = async (): Promise<void> => {
      await mkdir(routesDir, { recursive: true })
      await writeFile(routesPath, JSON.stringify({ staticRoutes, dynamicRoutes, sitemap }))
    }

    nuxt.hooks.hook('pages:resolved', async (resolved) => {
      const allPaths = convertNuxtPagesToPaths(resolved, { keepDynamic: true, locales: i18nLocales })
      staticRoutes = allPaths.filter(p => !p.link.includes(':')).map(p => p.link)
      dynamicRoutes = allPaths.filter(p => p.link.includes(':')).map(p => p.link)
      await writeRoutesFile()
    })

    // Enrich with sitemap URLs once dev server is ready
    if (hasSitemapModule && nuxt.options.dev) {
      let debounceTimer: ReturnType<typeof setTimeout> | undefined
      nuxt.hooks.hook('listen', (_server, listener) => {
        const baseURL = `http://localhost:${listener.port}`
        const enrichRoutes = async (): Promise<void> => {
          const debug = await $fetch<{ globalSources: { urls: { loc: string }[] }[] }>(`${baseURL}/__sitemap__/debug.json`)
            .catch(() => {
              // sitemap enrichment is best effort: the debug endpoint is missing on older
              // @nuxtjs/sitemap versions, and route checking works fine without it
              return null
            })
          if (!debug)
            return
          const baseOrigin = new URL(baseURL).origin
          const sitemapPaths = debug.globalSources
            .flatMap(s => s.urls)
            .map((u) => {
              const parsed = new URL(u.loc, baseURL)
              if (parsed.origin !== baseOrigin)
                return null
              return parsed.pathname || '/'
            })
            .filter((p): p is string => !!p && p.startsWith('/'))
          staticRoutes = [...new Set([...staticRoutes, ...sitemapPaths])]
          sitemap = true
          await writeRoutesFile()
        }
        enrichRoutes()
        nuxt.hooks.hook('builder:watch', () => {
          clearTimeout(debounceTimer)
          debounceTimer = setTimeout(enrichRoutes, 500)
        })
      })
    }

    // @nuxt/eslint auto-registration
    // @ts-expect-error untyped hook from @nuxt/eslint
    nuxt.hook('eslint:config:addons', (addons) => {
      addons.push({
        name: 'nuxt-link-checker',
        getConfigs: () => ({
          imports: [{ from: 'nuxt-link-checker/eslint', name: 'default', as: 'linkCheckerPlugin' }],
          configs: [
            `{
              name: 'nuxt-link-checker/valid-route',
              files: ['**/*.vue', '**/*.ts'],
              plugins: { 'link-checker': linkCheckerPlugin },
              rules: {
                'link-checker/valid-route': 'error',
                'link-checker/valid-sitemap-link': 'warn',
              },
            }`,
            `{
              name: 'nuxt-link-checker/valid-route-markdown',
              files: ['**/*.md'],
              plugins: { 'link-checker': linkCheckerPlugin },
              processor: 'link-checker/markdown',
              rules: {
                'link-checker/valid-route': 'error',
                'link-checker/valid-sitemap-link': 'warn',
              },
            }`,
          ],
        }),
      })
    })

    if (config.runOnBuild) {
      prerender(config, version, routeFileMap)
    }
  },
})
