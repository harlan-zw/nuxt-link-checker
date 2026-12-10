import { realpath } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'pathe'

// file types that hold link sources: components, pages and content
const sourceFileExtensions = new Set(['.vue', '.js', '.jsx', '.mjs', '.ts', '.tsx', '.mts', '.md', '.mdx', '.markdown', '.html'])

/**
 * Whether `path` is a source file inside `dir`.
 * Hidden files, such as `.env`, and dependencies in `node_modules` are not source files.
 * A path outside `dir` starts with a `..` segment, so it is hidden too.
 */
function isProjectSourceFile(dir: string, path: string): boolean {
  const rel = relative(dir, path)
  if (rel === '' || isAbsolute(rel))
    return false
  return rel.split('/').every(segment => !segment.startsWith('.') && segment !== 'node_modules')
    && sourceFileExtensions.has(extname(rel).toLowerCase())
}

/**
 * Resolve source file paths against `rootDir` and keep only the source files inside it.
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
      return realPath && isProjectSourceFile(realRoot, realPath) ? path : undefined
    }),
  )
  return files.filter((path): path is string => !!path)
}
