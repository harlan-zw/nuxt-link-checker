import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'pathe'

function isInsideDirectory(dir: string, path: string): boolean {
  const rel = relative(dir, path)
  return rel !== '' && rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)
}

/**
 * Resolve source file paths against `rootDir` and keep only the files inside it.
 * The check uses the real path, so `..` segments and symlinks cannot reach files outside the project.
 * The returned paths keep their resolved form, so callers show the same paths as before.
 */
export async function resolveProjectFilePaths(rootDir: string, paths: string[]): Promise<string[]> {
  const realRoot = await realpath(rootDir)
  const files = await Promise.all(
    [...new Set(paths.filter(Boolean).map(path => resolve(rootDir, path)))].map(async (path) => {
      const realPath = await realpath(path).catch(() => {
        // a missing file has no previews, so dropping it changes nothing
        return undefined
      })
      return realPath && isInsideDirectory(realRoot, realPath) ? path : undefined
    }),
  )
  return files.filter((path): path is string => !!path)
}
