import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createResolver } from '@nuxt/kit'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { join, relative } from 'pathe'
import { describe, expect, it } from 'vitest'
import { VueTemplateMulti, VueTemplateSingle } from '../const'

const { resolve } = createResolver(import.meta.url)

describe('basic', async () => {
  await setup({
    rootDir: resolve('../fixtures/basic'),
    dev: true,
  })
  it('endpoint inspect single', async () => {
    const singleInspect = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [
          {
            paths: [VueTemplateSingle],
            link: '/foo',
            textContent: 'Foo',
          },
        ],
        ids: [],
      },
    })
    for (const inspect of singleInspect) {
      for (const source of inspect.sources) {
        source.filepath = source.filepath.replace(resolve('../fixtures/basic'), '')
      }
      // for diff
      for (const diff of inspect.diff) {
        diff.filepath = diff.filepath.replace(resolve('../fixtures/basic'), '')
      }
    }
    expect(singleInspect).toMatchInlineSnapshot(`
      [
        {
          "diff": [
            {
              "code": "<template>
        <NuxtLink to="/foo">
          Foo
        </NuxtLink>
      </template>
      ",
              "diff": {
                "added": [],
                "removed": [],
                "result": "<template>
        <NuxtLink to="/foo">
          Foo
        </NuxtLink>
      </template>",
              },
              "filepath": "/components/VueTemplateSingle.vue",
            },
          ],
          "error": [
            {
              "message": "Should not respond with status code 404 (Page not found: /foo).",
              "name": "no-error-response",
              "scope": "error",
            },
          ],
          "fix": "/foo",
          "link": "/foo",
          "passes": false,
          "sources": [
            {
              "filepath": "/components/VueTemplateSingle.vue",
              "lang": "vue",
              "previews": [
                {
                  "code": "<template>
        <NuxtLink to="/foo">
          Foo
        </NuxtLink>",
                  "columnNumber": 14,
                  "lineNumber": 2,
                },
              ],
            },
          ],
          "textContent": "Foo",
          "warning": [],
        },
      ]
    `)
  })

  it('endpoint inspect redirect', async () => {
    const [result] = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [
          {
            paths: [VueTemplateSingle],
            link: '/moved-permanently',
            textContent: 'Moved page',
          },
        ],
        ids: [],
      },
    })
    expect(result.warning.map((w: any) => ({ name: w.name, fix: w.fix }))).toEqual([{ name: 'redirects', fix: '/' }])
  })

  it('endpoint inspect links that need no fetch', async () => {
    const tasks = [
      { link: 'javascript:history.back()' },
      { link: '' },
      { link: 'mailto:hello@example.com' },
      { link: 'https://example.invalid' },
    ]
    const results = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: tasks.map(task => ({ ...task, paths: [], textContent: 'Link' })),
        ids: [],
      },
    })
    expect(results.map((r: any) => ({
      link: r.link,
      passes: r.passes,
      errors: r.error?.map((e: any) => e.name),
      warnings: r.warning?.map((w: any) => w.name),
    }))).toEqual([
      { link: 'javascript:history.back()', passes: false, errors: ['no-javascript'], warnings: [] },
      { link: '', passes: false, errors: [], warnings: ['no-missing-href'] },
      { link: 'mailto:hello@example.com', passes: true, errors: [], warnings: [] },
      // an external URL whose last segment holds a dot is inspected, not skipped as a dev asset
      { link: 'https://example.invalid', passes: true, errors: [], warnings: [] },
    ])
  })

  it('endpoint inspect public directory index', async () => {
    // public/demo/index.html loads style.css relatively, so only /demo/ renders it correctly
    const results = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: ['/demo/', '/demo'].map(link => ({ paths: [], link, textContent: 'Demo' })),
        ids: [],
      },
    })
    expect(results.map((r: any) => ({ link: r.link, errors: r.error.map((e: any) => e.name), warnings: r.warning.map((w: any) => w.name), fix: r.fix }))).toEqual([
      // the build scan finds the directory index in the public directory, so dev must not report a 404
      { link: '/demo/', errors: [], warnings: [], fix: '/demo/' },
      { link: '/demo', errors: [], warnings: expect.arrayContaining(['trailing-slash']), fix: '/demo/' },
    ])
  })

  it('endpoint inspect same-page fragment link', async () => {
    const results = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: ['#team', '#tem'].map(link => ({ paths: [], link, textContent: 'Team' })),
        ids: ['team'],
        path: '/about',
      },
    })
    expect(results.map((r: any) => ({ passes: r.passes, errors: r.error?.map((e: any) => e.name) }))).toEqual([
      { passes: true, errors: [] },
      { passes: false, errors: ['missing-hash'] },
    ])
  })

  it('endpoint inspect multi', async () => {
    const singleInspect = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [
          {
            paths: [VueTemplateMulti],
            link: '/foo',
            textContent: 'Foo',
          },
        ],
        ids: [],
      },
    })
    for (const inspect of singleInspect) {
      for (const source of inspect.sources) {
        source.filepath = source.filepath.replace(resolve('../fixtures/basic'), '')
      }
      // for diff
      for (const diff of inspect.diff) {
        diff.filepath = diff.filepath.replace(resolve('../fixtures/basic'), '')
      }
    }
    expect(singleInspect).toMatchInlineSnapshot(`
      [
        {
          "diff": [
            {
              "code": "<script setup>
      </script>

      <template>
        <div>
          <NuxtLink to="/foo" data-first>
            Foo
          </NuxtLink>
          <div>
            Lorem ipsum dolor sit amet, consectetur adipisicing elit. Adipisci alias amet at commodi consectetur cum dolores, earum, eveniet id illum molestias mollitia nesciunt nisi nulla quaerat quia similique temporibus unde.
          </div>
          <NuxtLink to="/foo" data-second>
            Test
          </NuxtLink>
        </div>
      </template>
      ",
              "diff": {
                "added": [],
                "removed": [],
                "result": "<script setup>
      </script>

      <template>
        <div>
          <NuxtLink to="/foo" data-first>
            Foo
          </NuxtLink>
          <div>
            Lorem ipsum dolor sit amet, consectetur adipisicing elit. Adipisci alias amet at commodi consectetur cum dolores, earum, eveniet id illum molestias mollitia nesciunt nisi nulla quaerat quia similique temporibus unde.
          </div>
          <NuxtLink to="/foo" data-second>
            Test
          </NuxtLink>
        </div>
      </template>",
              },
              "filepath": "/components/VueTemplateMulti.vue",
            },
          ],
          "error": [
            {
              "message": "Should not respond with status code 404 (Page not found: /foo).",
              "name": "no-error-response",
              "scope": "error",
            },
          ],
          "fix": "/foo",
          "link": "/foo",
          "passes": false,
          "sources": [
            {
              "filepath": "/components/VueTemplateMulti.vue",
              "lang": "vue",
              "previews": [
                {
                  "code": "<template>
        <div>
          <NuxtLink to="/foo" data-first>
            Foo
          </NuxtLink>",
                  "columnNumber": 16,
                  "lineNumber": 6,
                },
                {
                  "code": "      Lorem ipsum dolor sit amet, consectetur adipisicing elit. Adipisci alias amet at commodi consectetur cum dolores, earum, eveniet id illum molestias mollitia nesciunt nisi nulla quaerat quia similique temporibus unde.
          </div>
          <NuxtLink to="/foo" data-second>
            Test
          </NuxtLink>",
                  "columnNumber": 16,
                  "lineNumber": 12,
                },
              ],
            },
          ],
          "textContent": "Foo",
          "warning": [],
        },
      ]
    `)
  })

  it('endpoint inspect document-relative link', async () => {
    // on /about, moved-permanently points at /moved-permanently, which redirects to the home page
    const [result] = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [{ paths: [], link: 'moved-permanently', textContent: 'Moved page' }],
        ids: [],
        path: '/about',
      },
    })
    expect(result.error).toEqual([])
    expect(result.warning.map((w: any) => w.name)).toEqual(['no-baseless', 'redirects'])

    // the fetch and the fix resolve against the same page URL, whatever slash the browser path has
    const [slashed] = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [{ paths: [], link: 'moved-permanently', textContent: 'Moved page' }],
        ids: [],
        path: '/about/',
      },
    })
    expect(slashed.error).toEqual([])
    expect(slashed.warning.map((w: any) => ({ name: w.name, fix: w.fix }))).toEqual([
      { name: 'no-baseless', fix: '/moved-permanently' },
      { name: 'redirects', fix: '/' },
    ])
  })

  it('endpoint inspect reads source files inside the project only', async () => {
    // a file outside the project that holds the same broken link
    const outsideFile = join(await mkdtemp(join(tmpdir(), 'link-checker-outside-')), 'outside.vue')
    await writeFile(outsideFile, '<template>\n  <NuxtLink to="/foo">Foo</NuxtLink>\n</template>\n')
    const [result] = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [{
          paths: [outsideFile, relative(resolve('../fixtures/basic'), outsideFile), '/etc/passwd', VueTemplateSingle],
          link: '/foo',
          textContent: 'Foo',
        }],
        ids: [],
      },
    })
    expect(result.passes).toBe(false)
    expect(result.sources.map((s: any) => s.filepath)).toEqual([VueTemplateSingle])
    expect(result.diff.map((d: any) => d.filepath)).toEqual([VueTemplateSingle])
  })

  it('endpoint inspect does not read project files outside the app sources', async () => {
    // nuxt.config.ts holds the quoted module name, which inspects as a broken relative link
    const [result] = await $fetch('/__link-checker__/inspect', {
      method: 'POST',
      body: {
        tasks: [{
          paths: ['nuxt.config.ts', resolve('../fixtures/basic/nuxt.config.ts'), 'server/middleware/moved.ts'],
          link: 'nuxt-link-checker',
          textContent: 'Link checker',
        }],
        ids: [],
      },
    })
    expect(result.passes).toBe(false)
    expect(result.sources).toEqual([])
  })
})
