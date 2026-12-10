import type { InspectionDiff, InspectionPreview } from '../types'
import { readFile } from 'node:fs/promises'
import { diffLines } from 'diff'
import MagicString from 'magic-string'

// 100 max size
export const lruFsCache = new Map<string, string>()

const regexEscapeRe = /[-/\\^$*+?.()|[\]{}]/g
// text before a quoted value that makes it a link destination: href="", :to="'", { to: '' }
const linkDestinationPrefixRe = /(?<![\w-])(?:to|href)["']?\s*[=:]\s*["']?$/

export function generateLinkSources(s: string, link: string): { start: number, end: number, lineNumber: number, columnNumber: number }[] {
  // escape link for regex
  const regEscapedLink = link.replace(regexEscapeRe, '\\$&')
  // match links like to="/about-us" or href='/about-us'
  const VueLinkRegExp = new RegExp(`(['"])${regEscapedLink}\\1`, 'g')
  // match links like [About Us](/about-us)
  const MdLinkRegExp = new RegExp(`\\]\\(${regEscapedLink}\\)`, 'g')
  const sources = []
  // offset of the current line in the file
  let lineStart = 0
  for (const [i, line] of s.split('\n').entries()) {
    const lineNumber = i + 1
    const quoted = [...line.matchAll(VueLinkRegExp)]
    // prefer link destinations, so another attribute with the same value stays as written
    const destinations = quoted.filter(match => linkDestinationPrefixRe.test(line.slice(0, match.index)))
    for (const match of destinations.length ? destinations : quoted) {
      // skip the opening quote
      const start = lineStart + match.index + 1
      sources.push({ start, end: start + link.length, lineNumber, columnNumber: match.index - 1 })
    }
    for (const match of line.matchAll(MdLinkRegExp)) {
      // skip the ](
      const start = lineStart + match.index + 2
      // column within the line, with the same anchor as Vue links above: two before the link start
      sources.push({ start, end: start + link.length, lineNumber, columnNumber: match.index })
    }
    lineStart += line.length + 1
  }
  return sources.sort((a, b) => a.start - b.start)
}

// amount of lines before and after the source line to show
const LINE_PREVIEW_OFFSET = 2

export async function generateFileLinkPreviews(filepath: string, link: string): Promise<{ previews: InspectionPreview[], lang: string, filepath: string }> {
  // use lruFsCache
  const contents = lruFsCache.has(filepath) ? lruFsCache.get(filepath)! : await readFile(filepath, 'utf8').catch(() => '')
  const previews = contents ? generateLinkSourcePreviews(contents, link) : []
  let lang = filepath.split('.').pop()
  if (!lang)
    lang = 'vue'
  lruFsCache.set(filepath, contents)
  if (lruFsCache.size > 100)
    lruFsCache.delete(lruFsCache.keys().next().value!)
  return { previews, lang, filepath }
}

export async function generateFileLinkDiff(filepath: string, original: string, replacement: string): Promise<{ diff: InspectionDiff, code: string, filepath: string }> {
  const contents = lruFsCache.has(filepath) ? lruFsCache.get(filepath)! : await readFile(filepath, 'utf8')
  lruFsCache.set(filepath, contents)
  if (lruFsCache.size > 100)
    lruFsCache.delete(lruFsCache.keys().next().value!)
  return {
    ...generateLinkDiff(contents, original, replacement),
    filepath,
  }
}

export function generateLinkSourcePreviews(s: string, link: string): InspectionPreview[] {
  // one preview per line, a line can hold the link more than once
  const sources = generateLinkSources(s, link)
    .filter((source, i, all) => all.findIndex(other => other.lineNumber === source.lineNumber) === i)
  const lines = s.split('\n')
  return sources.map(({ lineNumber, columnNumber }) => {
    // get the snippet, use LINE_PREVIEW_OFFSET
    // clamp at the first line, a negative start would count from the end of the file
    const code = lines.slice(Math.max(0, lineNumber - LINE_PREVIEW_OFFSET - 1), lineNumber + LINE_PREVIEW_OFFSET).join('\n')
    return { code, lineNumber, columnNumber }
  })
}

export function generateLinkDiff(s: string, originalLink: string, newLink: string): { diff: InspectionDiff, code: string } {
  const ms = new MagicString(s)
  const sources = generateLinkSources(s, originalLink)
  sources.forEach(({ start, end }) => {
    ms.remove(start, end)
    ms.prependRight(start, newLink)
  })

  return { diff: calculateDiff(s, ms.toString()), code: ms.toString() }
}

function calculateDiff(from: string, to: string): InspectionDiff {
  const diffs = diffLines(from.trim(), to.trim())

  const added: number[] = []
  const removed: number[] = []
  const result = []

  for (const diff of diffs) {
    const lines = diff.value.trimEnd().split('\n')
    for (const line of lines) {
      if (diff.added) {
        added.push(result.length)
        result.push(line)
      }
      else if (diff.removed) {
        removed.push(result.length)
        result.push(line)
      }
      else {
        result.push(line)
      }
    }
  }

  return {
    added,
    removed,
    result: result.join('\n'),
  }
}
