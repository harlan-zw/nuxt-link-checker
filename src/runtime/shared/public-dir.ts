import { existsSync, statSync } from 'node:fs'
import { join, resolve } from 'pathe'
import { decodePath, hasProtocol, parseURL, withLeadingSlash, withTrailingSlash } from 'ufo'

/**
 * Create a lookup for paths that resolve to a directory index in `publicDir`, such as `/demo/` for `public/demo/index.html`.
 */
export function createPublicDirectoryIndexLookup(publicDir: string): (path: string) => boolean {
  const root = resolve(publicDir)
  return (path) => {
    const index = join(root, decodePath(path), 'index.html')
    // a path that climbs out of the public directory is not one of its files
    return index.startsWith(`${root}/`) && existsSync(index)
  }
}

/**
 * Create a lookup for paths that a public asset directory serves as a file, such as `/files/report.html`
 * for `report.html` in a directory that `nitro.publicAssets` mounts at `/files`.
 */
export function createPublicAssetLookup(publicAssets: { dir: string, baseURL?: string }[]): (path: string) => boolean {
  const dirs = publicAssets.map(({ dir, baseURL }) => ({
    base: withTrailingSlash(withLeadingSlash(baseURL || '/')),
    root: resolve(dir),
  }))
  return (path) => {
    // a link with a host is never a file on disk
    if (hasProtocol(path, { acceptRelative: true }))
      return false
    return dirs.some(({ base, root }) => {
      if (!path.startsWith(base))
        return false
      const file = join(root, path.slice(base.length))
      // a path that climbs out of the directory is not one of its files
      return file.startsWith(`${root}/`) && existsSync(file) && statSync(file).isFile()
    })
  }
}

/**
 * Whether a site-relative link, such as `/demo/?tab=1`, points at a public directory index.
 * A link with a host is never a file on disk, so it is not one.
 */
export function isLinkToPublicDirectoryIndex(link: string, isPublicDirectoryIndex: (path: string) => boolean): boolean {
  if (hasProtocol(link, { acceptRelative: true }))
    return false
  return isPublicDirectoryIndex(parseURL(link).pathname)
}
