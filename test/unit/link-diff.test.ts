import { describe, expect, it } from 'vitest'
import { generateLinkDiff, generateLinkSourcePreviews } from '../../src/runtime/shared/diff'

function rewrite(source: string) {
  return generateLinkDiff(source, '/Foo', '/foo').code
}

describe('generateLinkDiff', () => {
  it('rewrites a Vue link on the first line', () => {
    expect(rewrite('<a href="/Foo">Foo</a>')).toBe('<a href="/foo">Foo</a>')
  })

  it('rewrites a Vue link after the first line', () => {
    expect(rewrite('<div>\n<a href="/Foo">Foo</a>\n</div>'))
      .toBe('<div>\n<a href="/foo">Foo</a>\n</div>')
  })

  it('rewrites every Vue link on one line', () => {
    expect(rewrite('<div>\n<a href="/Foo">A</a> <a href=\'/Foo\'>B</a>\n</div>'))
      .toBe('<div>\n<a href="/foo">A</a> <a href=\'/foo\'>B</a>\n</div>')
  })

  it('rewrites only the link attribute when another attribute holds the same value', () => {
    expect(rewrite('<div>\n<a href="/Foo" data-key="/Foo">A</a>\n</div>'))
      .toBe('<div>\n<a href="/foo" data-key="/Foo">A</a>\n</div>')
    expect(rewrite('<a data-key="/Foo" href="/Foo">A</a>'))
      .toBe('<a data-key="/Foo" href="/foo">A</a>')
    expect(rewrite('<a data-href="/Foo" href="/Foo">A</a>'))
      .toBe('<a data-href="/Foo" href="/foo">A</a>')
  })

  it('rewrites a bound link', () => {
    expect(rewrite('<NuxtLink :to="\'/Foo\'" data-x="/Foo">A</NuxtLink>'))
      .toBe('<NuxtLink :to="\'/foo\'" data-x="/Foo">A</NuxtLink>')
  })

  it('rewrites a link in an object', () => {
    expect(rewrite('const link = { label: \'x\', to: \'/Foo\' }'))
      .toBe('const link = { label: \'x\', to: \'/foo\' }')
  })

  it('rewrites every bare string when a line has no link attribute', () => {
    expect(rewrite('const links = [\'/Foo\', \'/Foo\']'))
      .toBe('const links = [\'/foo\', \'/foo\']')
  })

  it('rewrites a Markdown link on the first line', () => {
    expect(rewrite('See [Foo](/Foo) now.')).toBe('See [Foo](/foo) now.')
  })

  it('rewrites every Markdown link on one line', () => {
    expect(rewrite('# Title\n[A](/Foo) and [B](/Foo)'))
      .toBe('# Title\n[A](/foo) and [B](/foo)')
  })

  it('rewrites a Markdown link with nested brackets', () => {
    expect(rewrite('[[Foo]](/Foo)')).toBe('[[Foo]](/foo)')
  })

  it('rewrites Vue and Markdown links on one line', () => {
    expect(rewrite('<a href="/Foo">A</a> [B](/Foo)'))
      .toBe('<a href="/foo">A</a> [B](/foo)')
  })

  it('does not rewrite a longer link that starts with the same text', () => {
    const source = '<a href="/Foo/bar">A</a> [B](/Foo/bar)'
    expect(rewrite(source)).toBe(source)
  })
})

describe('generateLinkSourcePreviews', () => {
  it('returns one preview per line', () => {
    const previews = generateLinkSourcePreviews('<div>\n<a href="/Foo">A</a> <a href="/Foo">B</a>\n</div>', '/Foo')
    expect(previews.map(p => p.lineNumber)).toEqual([2])
  })
})
