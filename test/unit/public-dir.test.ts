import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createPublicAssetLookup, isLinkToPublicDirectoryIndex } from '../../src/runtime/shared/public-dir'

describe('isLinkToPublicDirectoryIndex', () => {
  const isPublicDirectoryIndex = (path: string): boolean => path === '/demo' || path === '/demo/'

  it.each(['/demo/', '/demo', '/demo/?present=1'])('finds the site-relative link %s', (link) => {
    expect(isLinkToPublicDirectoryIndex(link, isPublicDirectoryIndex)).toBe(true)
  })

  // a link with a host must be fetched, even when its path matches a public directory index
  it.each(['https://other.example/demo/', '//cdn.example/demo/', '/other/'])('does not find %s', (link) => {
    expect(isLinkToPublicDirectoryIndex(link, isPublicDirectoryIndex)).toBe(false)
  })
})

describe('createPublicAssetLookup', () => {
  const fixture = (path: string): string => fileURLToPath(new URL(`../fixtures/build-scan/${path}`, import.meta.url))
  const isPublicAsset = createPublicAssetLookup([
    { dir: fixture('public'), baseURL: '/' },
    { dir: fixture('files'), baseURL: '/files' },
  ])

  it.each([
    '/demo/index.html',
    '/files/report.html',
    '/files/report.html?v=1',
    '/files/q&a.html',
    '/files/q%26a.html',
    '/demo',
    '/demo/',
    '/files/guide',
    '/files/guide/?tab=1',
  ])('finds the file that serves %s', (path) => {
    expect(isPublicAsset(path)).toBe(true)
  })

  it('serves the index of the directory itself at its base URL', () => {
    const isGuide = createPublicAssetLookup([{ dir: fixture('files/guide'), baseURL: '/guide' }])
    expect(isGuide('/guide')).toBe(true)
    expect(isGuide('/guide/')).toBe(true)
    expect(isGuide('/guidebook')).toBe(false)
  })

  // a directory without an index is not a page, and a path must stay under the base URL and inside the directory
  it.each([
    '/files',
    '/files/',
    '/files/missing.html',
    '/files/missing.html?file=/files/report.html',
    '/report.html',
    '/files/../nuxt.config.ts',
    '/files/%2E%2E/nuxt.config.ts',
    '/files/50%off',
    '//demo/index.html',
    `/search?q=${'a'.repeat(300)}`,
  ])('does not find %s', (path) => {
    expect(isPublicAsset(path)).toBe(false)
  })
})
