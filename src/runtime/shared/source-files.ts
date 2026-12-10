import { resolve } from 'pathe'

/**
 * Resolve source file paths against `rootDir` and keep only the app source files.
 * `sourceFiles` comes from the server, such as the component, page and layout files Nuxt resolved.
 * A path that is not one of them, such as `nuxt.config.ts` or `/etc/passwd`, is dropped.
 */
export function resolveSourceFilePaths(rootDir: string, paths: string[], sourceFiles: Iterable<string>): string[] {
  const allowed = new Set([...sourceFiles].map(file => resolve(rootDir, file)))
  return [...new Set(paths.filter(Boolean).map(path => resolve(rootDir, path)))]
    .filter(path => allowed.has(path))
}
