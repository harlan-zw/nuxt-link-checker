import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { buildNuxt, createResolver, loadNuxt } from '@nuxt/kit'
import { describe, expect, it, vi } from 'vitest'

describe('generate', () => {
  it('basic', async ({ onTestFinished }) => {
    // Baseless links resolve against the site URL. Keep their responses local and stable.
    const server = createServer((_req, res) => {
      res.writeHead(404, 'Not Found').end()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    onTestFinished(async () => {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    })
    vi.stubEnv('NUXT_PUBLIC_SITE_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('prerender', 'true')
    vi.stubEnv('NITRO_PRESET', 'static')
    const { resolve } = createResolver(import.meta.url)
    const rootDir = resolve('../../playground')
    const nuxt = await loadNuxt({
      rootDir,
      overrides: {
        nitro: {
          preset: 'static',
        },
        _generate: true,
      },
    })
    await buildNuxt(nuxt)

    await new Promise(resolve => setTimeout(resolve, 1000))

    const reportJson = (await readFile(resolve(rootDir, '.output/public/__link-checker__/link-checker-report.json'), 'utf-8'))
    expect(reportJson).toMatchInlineSnapshot(`
      "[
        {
          "route": "/",
          "reports": [
            {
              "error": [],
              "warning": [
                {
                  "name": "redirects",
                  "scope": "warning",
                  "message": "Should not redirect.",
                  "tip": "Redirects use up your crawl budget and increase loading times, it's recommended to avoid them when possible.",
                  "fix": "/redirected",
                  "fixDescription": "Set to redirect URL /redirected."
                }
              ],
              "fix": "/redirected",
              "link": "/redirect",
              "passes": false,
              "textContent": "valid link to redirect"
            },
            {
              "error": [],
              "warning": [
                {
                  "name": "no-uppercase-chars",
                  "scope": "warning",
                  "message": "Links should not contain uppercase characters.",
                  "fix": "/about/billy%20bob",
                  "fixDescription": "Convert to lowercase."
                }
              ],
              "fix": "/about/billy%20bob",
              "link": "/about/Billy%20Bob",
              "passes": false,
              "textContent": "Dynamic Encoded Path"
            },
            {
              "error": [],
              "warning": [
                {
                  "name": "no-missing-href",
                  "scope": "warning",
                  "message": "For accessibility and UX anchor tags require a href attribute.",
                  "tip": "Use a button element with type=\\"button\\" instead if the link is not navigational."
                }
              ],
              "fix": "",
              "link": "",
              "passes": false,
              "textContent": "missing href"
            },
            {
              "error": [],
              "warning": [
                {
                  "name": "no-double-slashes",
                  "scope": "warning",
                  "message": "Links should not contain double slashes.",
                  "fix": "/oops",
                  "fixDescription": "Remove double slashes."
                }
              ],
              "fix": "/oops",
              "link": "//oops",
              "passes": false,
              "textContent": "double slash"
            },
            {
              "error": [],
              "warning": [
                {
                  "name": "no-double-slashes",
                  "scope": "warning",
                  "message": "Links should not contain double slashes.",
                  "fix": "/oops",
                  "fixDescription": "Remove double slashes."
                }
              ],
              "fix": "/oops",
              "link": "//oops",
              "passes": false,
              "textContent": "double slash"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found)."
                }
              ],
              "warning": [
                {
                  "name": "no-non-ascii-chars",
                  "scope": "warning",
                  "message": "Links should not contain non-ascii characters.",
                  "fix": "/users/%F0%9F%91%A8%E2%80%8D%F0%9F%91%A9%E2%80%8D%F0%9F%91%A6/photos/%F0%9F%8C%85-vacation",
                  "fixDescription": "Encode non-ascii characters."
                }
              ],
              "fix": "/users/%F0%9F%91%A8%E2%80%8D%F0%9F%91%A9%E2%80%8D%F0%9F%91%A6/photos/%F0%9F%8C%85-vacation",
              "link": "/users/👨‍👩‍👦/photos/🌅-vacation",
              "passes": false,
              "textContent": "non-ascii"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found).",
                  "fix": "/foo",
                  "fixDescription": "Did you mean /foo?"
                }
              ],
              "warning": [
                {
                  "name": "no-whitespace",
                  "scope": "warning",
                  "message": "Links should not contain whitespace.",
                  "tip": "Use hyphens to separate words instead of spaces."
                }
              ],
              "fix": "/foo",
              "link": "/ oops",
              "passes": false,
              "textContent": "whitespace"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found)."
                }
              ],
              "warning": [],
              "fix": "/oopsthisisamistake",
              "link": "/oopsthisisamistake",
              "passes": false,
              "textContent": "uppercase"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found).",
                  "canRetry": true
                }
              ],
              "warning": [
                {
                  "name": "no-whitespace",
                  "scope": "warning",
                  "message": "Links should not contain whitespace.",
                  "tip": "Use hyphens to separate words instead of spaces."
                },
                {
                  "name": "no-baseless",
                  "scope": "warning",
                  "message": "Links should be root relative.",
                  "fix": "/this is a very bad link",
                  "fixDescription": "Use the root relative path /this is a very bad link."
                }
              ],
              "fix": "/this is a very bad link",
              "link": "this is a very bad link",
              "passes": false,
              "textContent": "very bad link"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found).",
                  "fix": "/about",
                  "fixDescription": "Did you mean /about?"
                }
              ],
              "warning": [],
              "fix": "/about",
              "link": "/abot",
              "passes": false,
              "textContent": "page typo with magic fix"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found)."
                }
              ],
              "warning": [],
              "fix": "/404link",
              "link": "/404link",
              "passes": false,
              "textContent": "404 links"
            },
            {
              "error": [
                {
                  "name": "no-javascript",
                  "scope": "error",
                  "tip": "Using a <button type=\\"button\\"> instead as a better practice.",
                  "message": "Should not use JavaScript"
                }
              ],
              "warning": [],
              "fix": "javascript:history.back()",
              "link": "javascript:history.back()",
              "passes": false,
              "textContent": "javascript link"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found)."
                }
              ],
              "warning": [
                {
                  "name": "trailing-slash",
                  "scope": "warning",
                  "message": "Should not have a trailing slash.",
                  "tip": "Incorrect trailing slashes can cause duplicate pages in search engines and waste crawl budget.",
                  "fix": "/completely-broken",
                  "fixDescription": "Removing trailing slash."
                }
              ],
              "fix": "/completely-broken",
              "link": "/completely-broken/",
              "passes": false,
              "textContent": "error and warning"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found).",
                  "fix": "/about",
                  "fixDescription": "Did you mean /about?"
                }
              ],
              "warning": [],
              "fix": "/about",
              "link": "/abt",
              "passes": false,
              "textContent": "page typo with magic fix - AGAIN 123"
            },
            {
              "error": [],
              "warning": [
                {
                  "name": "trailing-slash",
                  "scope": "warning",
                  "message": "Should not have a trailing slash.",
                  "tip": "Incorrect trailing slashes can cause duplicate pages in search engines and waste crawl budget.",
                  "fix": "/trailingslash",
                  "fixDescription": "Removing trailing slash."
                }
              ],
              "fix": "/trailingslash",
              "link": "/trailingslash/",
              "passes": false,
              "textContent": "trailing slash"
            },
            {
              "error": [],
              "warning": [
                {
                  "name": "redirects",
                  "scope": "warning",
                  "message": "Should not redirect.",
                  "tip": "Redirects use up your crawl budget and increase loading times, it's recommended to avoid them when possible.",
                  "fix": "/redirected",
                  "fixDescription": "Set to redirect URL /redirected."
                }
              ],
              "fix": "/redirected",
              "link": "/redirect",
              "passes": false,
              "textContent": "redirect link"
            }
          ]
        },
        {
          "route": "/fix-test",
          "reports": [
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found).",
                  "fix": "/about",
                  "fixDescription": "Did you mean /about?"
                }
              ],
              "warning": [],
              "fix": "/about",
              "link": "/abt",
              "passes": false,
              "textContent": "page typo with magic fix"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found)."
                }
              ],
              "warning": [
                {
                  "name": "trailing-slash",
                  "scope": "warning",
                  "message": "Should not have a trailing slash.",
                  "tip": "Incorrect trailing slashes can cause duplicate pages in search engines and waste crawl budget.",
                  "fix": "/404link",
                  "fixDescription": "Removing trailing slash."
                }
              ],
              "fix": "/404link",
              "link": "/404link/",
              "passes": false,
              "textContent": "404 links"
            },
            {
              "error": [
                {
                  "name": "no-javascript",
                  "scope": "error",
                  "tip": "Using a <button type=\\"button\\"> instead as a better practice.",
                  "message": "Should not use JavaScript"
                }
              ],
              "warning": [],
              "fix": "javascript:history.back()",
              "link": "javascript:history.back()",
              "passes": false,
              "textContent": "javascript link"
            },
            {
              "error": [
                {
                  "name": "no-error-response",
                  "scope": "error",
                  "message": "Should not respond with status code 404 (Page not found)."
                }
              ],
              "warning": [
                {
                  "name": "trailing-slash",
                  "scope": "warning",
                  "message": "Should not have a trailing slash.",
                  "tip": "Incorrect trailing slashes can cause duplicate pages in search engines and waste crawl budget.",
                  "fix": "/completely-broken",
                  "fixDescription": "Removing trailing slash."
                }
              ],
              "fix": "/completely-broken",
              "link": "/completely-broken/",
              "passes": false,
              "textContent": "error and warning"
            }
          ]
        }
      ]"
    `)

    const reportMarkdown = (await readFile(resolve(rootDir, '.output/public/__link-checker__/link-checker-report.md'), 'utf-8'))
    // need to remove Generated line to avoid snapshot failure
    expect(reportMarkdown.split('\n').filter(s => !s.includes('Generated')).join('\n')).toMatchInlineSnapshot(`
      "# Nuxt Link Checker Report


      ## Summary

      - **Pages checked:** 14
      - **Pages with issues:** 2
      - **Total errors:** 13
      - **Total warnings:** 13
      - **Orphan pages:** 5

      ---

      ## Table of Contents

      - [/](#)
      - [/fix-test](#fix-test)

      ---

      ## ❌ [/](/) (9 errors, 11 warnings)

      ### Link: [/redirect](/redirect)
      > Link text: "valid link to redirect"
      #### Warnings
      - **redirects:** Should not redirect.
        - *Suggestion:* Set to redirect URL /redirected.
      - **redirects:** Should not redirect.
        - *Suggestion:* Set to redirect URL /redirected.
      ### Link: [/about/Billy%20Bob](/about/Billy%20Bob)
      > Link text: "Dynamic Encoded Path"
      #### Warnings
      - **no-uppercase-chars:** Links should not contain uppercase characters.
        - *Suggestion:* Convert to lowercase.
      ### Link: []()
      > Link text: "missing href"
      #### Warnings
      - **no-missing-href:** For accessibility and UX anchor tags require a href attribute.
      ### Link: [//oops](//oops)
      > Link text: "double slash"
      #### Warnings
      - **no-double-slashes:** Links should not contain double slashes.
        - *Suggestion:* Remove double slashes.
      - **no-double-slashes:** Links should not contain double slashes.
        - *Suggestion:* Remove double slashes.
      ### Link: [/users/👨‍👩‍👦/photos/🌅-vacation](/users/👨‍👩‍👦/photos/🌅-vacation)
      > Link text: "non-ascii"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      #### Warnings
      - **no-non-ascii-chars:** Links should not contain non-ascii characters.
        - *Suggestion:* Encode non-ascii characters.
      ### Link: [/ oops](/ oops)
      > Link text: "whitespace"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
        - *Suggestion:* Did you mean /foo?
      #### Warnings
      - **no-whitespace:** Links should not contain whitespace.
      ### Link: [/oopsthisisamistake](/oopsthisisamistake)
      > Link text: "uppercase"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      ### Link: [this is a very bad link](this is a very bad link)
      > Link text: "very bad link"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      #### Warnings
      - **no-whitespace:** Links should not contain whitespace.
      - **no-baseless:** Links should be root relative.
        - *Suggestion:* Use the root relative path /this is a very bad link.
      ### Link: [/abot](/abot)
      > Link text: "page typo with magic fix"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
        - *Suggestion:* Did you mean /about?
      ### Link: [/404link](/404link)
      > Link text: "404 links"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      ### Link: [javascript:history.back()](javascript:history.back())
      > Link text: "javascript link"
      #### Errors
      - **no-javascript:** Should not use JavaScript
      ### Link: [/completely-broken/](/completely-broken/)
      > Link text: "error and warning"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      #### Warnings
      - **trailing-slash:** Should not have a trailing slash.
        - *Suggestion:* Removing trailing slash.
      ### Link: [/abt](/abt)
      > Link text: "page typo with magic fix - AGAIN 123"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
        - *Suggestion:* Did you mean /about?
      ### Link: [/trailingslash/](/trailingslash/)
      > Link text: "trailing slash"
      #### Warnings
      - **trailing-slash:** Should not have a trailing slash.
        - *Suggestion:* Removing trailing slash.

      <div align="right"><a href="#nuxt-link-checker-report">↑ Back to top</a></div>

      ---

      ## ❌ [/fix-test](/fix-test) (4 errors, 2 warnings)

      ### Link: [/abt](/abt)
      > Link text: "page typo with magic fix"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
        - *Suggestion:* Did you mean /about?
      ### Link: [/404link/](/404link/)
      > Link text: "404 links"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      #### Warnings
      - **trailing-slash:** Should not have a trailing slash.
        - *Suggestion:* Removing trailing slash.
      ### Link: [javascript:history.back()](javascript:history.back())
      > Link text: "javascript link"
      #### Errors
      - **no-javascript:** Should not use JavaScript
      ### Link: [/completely-broken/](/completely-broken/)
      > Link text: "error and warning"
      #### Errors
      - **no-error-response:** Should not respond with status code 404 (Page not found).
      #### Warnings
      - **trailing-slash:** Should not have a trailing slash.
        - *Suggestion:* Removing trailing slash.

      <div align="right"><a href="#nuxt-link-checker-report">↑ Back to top</a></div>

      ---

      ## Orphan Pages

      These prerendered pages have no inbound internal links from other prerendered pages.

      - \`/absolute\`
      - \`/fix-test\`
      - \`/foo\`
      - \`/new-rename-test\`
      - \`/with-canonical\`
      "
    `)

    const reportHtml = await readFile(resolve(rootDir, '.output/public/__link-checker__/link-checker-report.html'), 'utf-8')
    expect(reportHtml).toContain('Orphan Pages (5)')
    expect(reportHtml).toContain('/with-canonical')
  })
})
