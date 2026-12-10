import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { beforeAll, describe, expect, it } from 'vitest'
import { resolveProjectFilePaths } from '../../src/runtime/shared/project-files'

describe('resolveProjectFilePaths', () => {
  let base: string
  let rootDir: string
  let outsideFile: string

  beforeAll(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), 'link-checker-project-')))
    rootDir = join(base, 'project')
    await mkdir(join(rootDir, 'pages'), { recursive: true })
    await writeFile(join(rootDir, 'pages/index.vue'), '')
    await writeFile(join(rootDir, '.env'), '')
    await writeFile(join(rootDir, 'secrets.json'), '')
    await mkdir(join(rootDir, '.git'))
    await writeFile(join(rootDir, '.git/config.js'), '')
    await mkdir(join(rootDir, 'node_modules/pkg'), { recursive: true })
    await writeFile(join(rootDir, 'node_modules/pkg/index.js'), '')
    outsideFile = join(base, 'outside.vue')
    await writeFile(outsideFile, '')
    // a sibling that shares the project directory name as a prefix
    await mkdir(join(base, 'project-other'))
    await writeFile(join(base, 'project-other/index.vue'), '')
    // a link inside the project that points outside it
    await symlink(outsideFile, join(rootDir, 'pages/linked.vue'))
  })

  it('keeps files inside the project', async () => {
    expect(await resolveProjectFilePaths(rootDir, [join(rootDir, 'pages/index.vue'), 'pages/index.vue']))
      .toEqual([join(rootDir, 'pages/index.vue')])
  })

  it('drops files outside the project', async () => {
    expect(await resolveProjectFilePaths(rootDir, [
      outsideFile,
      '../outside.vue',
      'pages/../../outside.vue',
      join(base, 'project-other/index.vue'),
      '/etc/passwd',
    ])).toEqual([])
  })

  // link sources live in components and pages, so other project files are never read
  it('drops project files that cannot hold a link source', async () => {
    expect(await resolveProjectFilePaths(rootDir, ['.env', 'secrets.json', '.git/config.js', 'node_modules/pkg/index.js'])).toEqual([])
  })

  it('drops a symlink that points outside the project', async () => {
    expect(await resolveProjectFilePaths(rootDir, ['pages/linked.vue'])).toEqual([])
  })

  it('drops missing files and the project directory', async () => {
    expect(await resolveProjectFilePaths(rootDir, ['pages/missing.vue', '', rootDir])).toEqual([])
  })
})
