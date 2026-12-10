import { describe, expect, it } from 'vitest'
import { resolveSourceFilePaths } from '../../src/runtime/shared/source-files'

describe('resolveSourceFilePaths', () => {
  const rootDir = '/project'
  const sourceFiles = ['/project/components/Nav.vue', '/project/pages/index.vue', '/layer/components/Card.vue']

  it('keeps app source files, by absolute or relative path', () => {
    expect(resolveSourceFilePaths(rootDir, ['/project/components/Nav.vue', 'pages/index.vue', 'components/Nav.vue'], sourceFiles))
      .toEqual(['/project/components/Nav.vue', '/project/pages/index.vue'])
  })

  it('keeps a layer component outside the project', () => {
    expect(resolveSourceFilePaths(rootDir, ['/layer/components/Card.vue'], sourceFiles)).toEqual(['/layer/components/Card.vue'])
  })

  it('drops files that are not app source files', () => {
    expect(resolveSourceFilePaths(rootDir, [
      'nuxt.config.ts',
      '.env',
      'server/api/secret.ts',
      '/etc/passwd',
      '../outside.vue',
      'pages/../../project/pages/missing.vue',
      '',
      rootDir,
    ], sourceFiles)).toEqual([])
  })

  it('resolves `..` segments before the lookup', () => {
    expect(resolveSourceFilePaths(rootDir, ['pages/../components/Nav.vue'], sourceFiles)).toEqual(['/project/components/Nav.vue'])
  })
})
