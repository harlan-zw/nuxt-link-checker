import { describe, expect, it } from 'vitest'
import { isLinkToPublicDirectoryIndex } from '../../src/runtime/shared/public-dir'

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
