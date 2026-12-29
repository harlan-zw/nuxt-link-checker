import { createDefu } from 'defu'
import Fuse from 'fuse.js'
import { fixSlashes } from 'nuxt-site-config/urls'
import { createError, defineEventHandler, readBody, serverFetch, useRuntimeConfig } from 'nuxt/server'
import { createFetch } from 'ofetch'
import { resolve } from 'pathe'
import { hasProtocol, parseURL } from 'ufo'
// @ts-expect-error untyped
import sourceFiles from '#nuxt-link-checker/source-files.mjs'
import { getSiteConfig } from '#site-config/server/composables/getSiteConfig'
import { createPublicDirectoryIndexLookup, generateFileLinkDiff, generateFileLinkPreviews, getLinkResponse, hasConfiguredFileExtension, inspect, isLinkToPublicDirectoryIndex, lruFsCache, prefixAppBase, resolveSourceFilePaths, stripAppBase } from '../../../shared'

interface InspectTask {
  link: string
  textContent: string
  paths: string[]
}

interface InspectRequestBody {
  path?: string
  tasks: InspectTask[]
  ids: string[]
}

const merger = createDefu((obj, key, value) => {
  // merge arrays using a set
  if (Array.isArray(obj[key]) && Array.isArray(value))
    // @ts-expect-error untyped
    obj[key] = Array.from(new Set([...obj[key], ...value]))
  return obj[key]
})

function mergeOnKey<T, K extends keyof T>(arr: T[], key: K): T[] {
  const res: Record<string, T> = {}
  arr.forEach((item) => {
    const k = item[key] as string
    // @ts-expect-error untyped
    res[k] = merger(item, res[k] || {})
  })
  return Object.values(res)
}

function isInternalRoute(path: string, fileExtensions: unknown): boolean {
  if (path.startsWith('/__') || path.startsWith('@'))
    return true
  // a link with a scheme or host, such as https://nuxt.com or javascript:history.back(), is never a dev asset
  if (hasProtocol(path, { acceptRelative: true }))
    return false

  const lastSegment = path.split('/').pop() || path
  return lastSegment.includes('.') && !hasConfiguredFileExtension(parseURL(path).pathname, fileExtensions)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function parseInspectTasks(value: unknown): InspectTask[] | undefined {
  if (!Array.isArray(value))
    return

  const tasks = value.filter((task): task is InspectTask => {
    return isRecord(task)
      && typeof task.link === 'string'
      && typeof task.textContent === 'string'
      && isStringArray(task.paths)
  })

  return tasks.length === value.length ? tasks : undefined
}

function parseInspectRequestBody(body: unknown): InspectRequestBody {
  if (!isRecord(body)) {
    throw createError({
      status: 400,
      statusText: 'Invalid link checker inspection payload.',
    })
  }

  const tasks = parseInspectTasks(body.tasks)
  const ids = isStringArray(body.ids) ? body.ids : undefined
  const path = body.path

  if (!tasks || !ids || (path !== undefined && typeof path !== 'string')) {
    throw createError({
      status: 400,
      statusText: 'Invalid link checker inspection payload.',
    })
  }

  return { tasks, ids, path }
}

// verify a link
export default defineEventHandler(async (e) => {
  const appBaseURL = useRuntimeConfig().app.baseURL
  const localFetch = createFetch({
    fetch: (input, init) => {
      if (typeof input === 'string' && input.startsWith('/')) {
        const appPath = stripAppBase(input, appBaseURL)
        if (appPath === null)
          return Promise.resolve(new Response(null, { status: 404, statusText: 'Not Found' }))
        return serverFetch(e, appPath, init)
      }
      return globalThis.fetch(input, init)
    },
  })
  const { tasks, ids, path } = parseInspectRequestBody(await readBody(e))
  const runtimeConfig = useRuntimeConfig().public['nuxt-link-checker'] || {} as any
  const appFromPath = fixSlashes(false, path ?? '/')
  const rawIsPublicDirectoryIndex = createPublicDirectoryIndexLookup(runtimeConfig.publicDir)
  const partialCtx = {
    ids,
    // public page URL (including appBaseURL) so no-baseless fixes and same-page hash checks match the crawler
    fromPath: prefixAppBase(appFromPath, appBaseURL),
    appBaseURL,
    siteConfig: getSiteConfig(e),
    isPublicDirectoryIndex: (p: string) => {
      const appPath = stripAppBase(p, appBaseURL)
      return appPath !== null && rawIsPublicDirectoryIndex(appPath)
    },
  } as const
  // allow editing files to trigger a cache clear
  lruFsCache.clear()
  const links: { link: string, title: string, file?: string }[] = await (await serverFetch(e, '/__link-checker__/links')).json()
  const pageSearchLinks = mergeOnKey(links, 'link').map(entry => ({
    ...entry,
    link: entry.link ? prefixAppBase(entry.link, appBaseURL) : entry.link,
  }))
  const pageSearch = new Fuse<{ link: string, title?: string }>(pageSearchLinks, {
    keys: ['link', 'title'],
    threshold: 0.5,
  })
  return Promise.all(
    tasks.map(async ({ link, paths, textContent }) => {
      // do a quick check for links that are always safe
      if (isInternalRoute(link, partialCtx.siteConfig.fileExtensions))
        return { passes: true }

      const response = await getLinkResponse({
        link,
        timeout: runtimeConfig.fetchTimeout,
        fetchRemoteUrls: runtimeConfig.fetchRemoteUrls,
        fetch: localFetch,
        appBaseURL,
        siteUrl: partialCtx.siteConfig.url,
        // getLinkResponse prefixes fromPath with appBaseURL so the fetch and the no-baseless fix resolve against the same public page URL
        fromPath: appFromPath,
        trailingSlash: partialCtx.siteConfig.trailingSlash,
        // the dev server fetch does not return public directory indexes, so look on disk as the build scan does
        isInStorage(path) {
          return isLinkToPublicDirectoryIndex(path, rawIsPublicDirectoryIndex)
        },
      })
      const result = inspect({
        ...partialCtx,
        link,
        textContent,
        pageSearch,
        response,
        skipInspections: runtimeConfig.skipInspections,
      })
      // an empty link matches every empty string in the file, so it has no source to show
      if (!result.passes && link) {
        // the server knows the source file of the page, so trust it first
        const pageFile = links.find(l => l.file && l.link === path)?.file
        // the client sends paths in the request body, so read only the app source files that the server knows
        const clientFilePaths = resolveSourceFilePaths(runtimeConfig.rootDir, paths.map((p) => {
          const [filepath] = p.split(':')
          return filepath || ''
        }), sourceFiles)
        const filePaths = [...new Set([
          ...(pageFile ? [resolve(runtimeConfig.rootDir, pageFile)] : []),
          ...clientFilePaths,
        ])]
        result.sources = (await Promise.all(filePaths.map(async filepath => await generateFileLinkPreviews(filepath, link))))
          .filter(s => s.previews.length)
        result.diff = (await Promise.all((result.sources || []).map(async ({ filepath }) => generateFileLinkDiff(filepath, link, result.fix!))))
      }
      return result
    }),
  )
})
