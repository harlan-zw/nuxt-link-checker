import type Fuse from 'fuse.js'
import type { Nitro } from 'nitropack'
import type { Nuxt } from 'nuxt/schema'
import type { $Fetch } from 'ofetch'
import type { SiteConfigResolved } from 'site-config-stack'
import type { Storage } from 'unstorage'
import type { ModuleOptions } from '../module'
import type { LinkInspectionResult, RuleReport } from '../runtime/types'
import { colors } from 'consola/utils'
import { relative, resolve } from 'pathe'
import { prefixAppBase } from '../runtime/shared/inspections/util.ts'
import { htmlTemplate } from './template.ts'
import { truncateString } from './util.ts'

export interface PathReport {
  route: string
  reports: Partial<LinkInspectionResult>[]
}

export interface ExtractedPayload {
  title?: string
  links: { link: string, role?: string, textContent: string }[]
  ids: string[]
  noindex?: boolean
}

export interface InspectionContext {
  fetch?: $Fetch
  urlFilter: (url: string) => boolean
  pageFilter: (url: string) => boolean
  config: ModuleOptions
  nuxt: Nuxt
  pageSearcher: Fuse<{ link: string, title?: string }>
  siteConfig: SiteConfigResolved
  nitro: Nitro
  storage: Storage
  storageFilepath: string
  totalRoutes: number
  version?: string
  isPrerenderingAllRoutes: boolean
  routeFileMap: Record<string, string>
  orphanPages?: string[]
  baseURL?: string
}

export async function generateReports(reports: PathReport[], ctx: InspectionContext): Promise<void> {
  const report = ctx.config.report || {}
  const reportPaths: string[] = []
  if (report.html) {
    reportPaths.push(await generateHtmlReport(reports, ctx))
  }

  if (report.markdown) {
    reportPaths.push(await generateMarkdownReport(reports, ctx))
  }

  if (report.json) {
    reportPaths.push(await generateJsonReport(reports, ctx))
  }
  if (reportPaths.length) {
    const nitro = ctx.nitro
    ctx.nitro.logger.info(
      `${colors.dim('Nuxt Link Checker')} Reports written to:`,
    )
    reportPaths.forEach((path) => {
      nitro.logger.log(`  • \`${relative(process.cwd(), path)}\``)
    })
  }
}

async function generateHtmlReport(reports: PathReport[], {
  storage,
  storageFilepath,
  totalRoutes,
  version,
  siteConfig,
  nitro,
  baseURL,
  orphanPages = [],
}: InspectionContext): Promise<string> {
  const timestamp = new Date().toLocaleString()
  const totalErrors = reports.reduce((sum, { reports }) =>
    sum + reports.filter(r => r.error?.length).length, 0)
  const totalWarnings = reports.reduce((sum, { reports }) =>
    sum + reports.filter(r => r.warning?.length).length, 0)

  // Collect issue frequencies
  const issueFrequency: Record<string, { count: number, type: 'error' | 'warning' }> = {}

  reports.forEach(({ reports: routeReports }) => {
    routeReports.forEach((report) => {
      // Process errors
      report.error?.forEach((err) => {
        const key = `${err.name}: ${err.message}`
        if (!issueFrequency[key]) {
          issueFrequency[key] = { count: 0, type: 'error' }
        }
        issueFrequency[key].count++
      })

      // Process warnings
      report.warning?.forEach((warning) => {
        const key = `${warning.name}: ${warning.message}`
        if (!issueFrequency[key]) {
          issueFrequency[key] = { count: 0, type: 'warning' }
        }
        issueFrequency[key].count++
      })
    })
  })

  const issuesList = Object.entries(issueFrequency)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([issue, { count, type }]) => {
      const iconClass = type === 'error' ? 'error-icon' : 'warning-icon'
      const icon = type === 'error' ? '✖' : '⚠'
      return `
      <li class="common-issue ${type}">
        <span class="${iconClass}" aria-hidden="true">${icon}</span>
        <span class="issue-count">${count}</span>
        <span class="issue-text">${issue}</span>
      </li>
    `
    })
    .join('')

  const issueSummary = issuesList
    ? `
  <div class="issues-summary">
    <ul class="common-issues-list">
      ${issuesList}
    </ul>
  </div>
`
    : ''

  // Get package version - you can add this to your module context
  const reportMeta = `
    <div class="report-meta">
      <div class="version">Nuxt Link Checker v${version}</div>
      <div class="timestamp">Generated: ${timestamp}</div>
    </div>
  `

  // Create summary section
  const summary = `
   <div class="summary">
      <h2>Summary</h2>
      <ul class="summary-stats">
        <li>
          <span class="stat-icon">📄</span>
          <span class="stat-label">Failing Pages</span>
          <span class="stat-value">${reports.length} / ${totalRoutes}</span>
        </li>
        <li>
          <span class="stat-icon">❌</span>
          <span class="stat-label">Total errors</span>
          <span class="stat-value error-count">${totalErrors}</span>
        </li>
        <li>
          <span class="stat-icon">⚠️</span>
          <span class="stat-label">Total warnings</span>
          <span class="stat-value warning-count">${totalWarnings}</span>
        </li>
        ${orphanPages.length
          ? `<li>
          <span class="stat-icon">ℹ️</span>
          <span class="stat-label">Orphan pages</span>
          <span class="stat-value">${orphanPages.length}</span>
        </li>`
          : ''}
      </ul>
    </div>
  `
  // Create a table of contents
  const tocHtml = reports
    .map(({ route, reports }) => {
      const errors = reports.filter(r => r.error?.length).length
      const warnings = reports.filter(r => r.warning?.length).length

      const statusClass = errors > 0 ? 'toc-error' : warnings > 0 ? 'toc-warning' : 'toc-valid'
      const statusEmoji = errors > 0 ? '❌' : warnings > 0 ? '⚠️' : '✅'
      const statusString = [
        errors > 0 ? `${errors} error${errors > 1 ? 's' : ''}` : '',
        warnings > 0 ? `${warnings} warning${warnings > 1 ? 's' : ''}` : '',
      ].filter(Boolean).join(', ')

      return `<li class="${statusClass}">
        <a style="display: block;" href="#route-${createAnchor(route)}">${statusEmoji} ${route}
        ${statusString ? `<span class="toc-status">(${statusString})</span>` : ''}
        </a>
      </li>`
    })
    .join('')

  const reportHtml = reports
    .map(({ route, reports }) => {
      const errors = reports.filter(r => r.error?.length).length
      const warnings = reports.filter(r => r.warning?.length).length

      const statusClass = errors > 0 ? 'status-error' : warnings > 0 ? 'status-warning' : 'status-valid'
      const statusString = [
        errors > 0 ? `${errors} error${errors > 1 ? 's' : ''}` : false,
        warnings > 0 ? `${warnings} warning${warnings > 1 ? 's' : ''}` : false,
      ].filter(Boolean).join(', ')

      const reportsHtml = reports
        .filter(r => r.error?.length || r.warning?.length)
        .map((r) => {
          const hasErrors = (r.error?.length ?? 0) > 0
          const hasWarnings = (r.warning?.length ?? 0) > 0
          const linkClass = hasErrors ? 'link-error' : hasWarnings ? 'link-warning' : 'link-valid'

          const errors = r.error?.map(error =>
            `<li class="error">
              <span class="error-icon" aria-hidden="true">✖</span>
              <span class="error-message">${error.message}</span>
              <span class="error-type">${error.name}</span>
              ${error.fix ? `<div class="fix-suggestion"><span class="fix-label">Suggestion:</span> ${error.fixDescription}</div>` : ''}
            </li>`,
          ) || []

          const warnings = r.warning?.map(warning =>
            `<li class="warning">
              <span class="warning-icon" aria-hidden="true">⚠</span>
              <span class="warning-message">${warning.message}</span>
              <span class="warning-type">${warning.name}</span>
              ${warning.fix ? `<div class="fix-suggestion"><span class="fix-label">Suggestion:</span> ${warning.fixDescription}</div>` : ''}
            </li>`,
          ) || []

          return `
          <div class="link-item ${linkClass}">
            <div class="link-header">
              <a href="${r.link}" class="link-url">${r.link}</a>
              <div class="link-text">${r.textContent ? `"${r.textContent}"` : ''}</div>
            </div>
            ${(errors.length + warnings.length) > 0
              ? `<ul class="issues-list">${[...errors, ...warnings].join('')}</ul>`
              : '<div class="valid-message">Valid</div>'}
          </div>`
        })
        .join('')

      return `
      <section id="route-${createAnchor(route)}" class="route-section ${statusClass}">
        <h2 class="route-header">
          <a href="${route}" class="route-link">${route}</a>
          <span class="route-status">${statusString}</span>
        </h2>
        <div class="route-issues">
          ${reportsHtml || '<div class="no-issues">No issues found</div>'}
        </div>
        <div class="back-to-top"><a href="#toc">↑ Back to Table of Contents</a></div>
      </section>`
    })
    .join('')
  // Add table of contents and styles for it
  const tableOfContents = `
      <h2>Table of Contents</h2>
    <div id="toc" class="table-of-contents">
      <ul class="toc-list">
        ${tocHtml || '<li>No issues found</li>'}
      </ul>
    </div>
    `

  const appBaseURL = baseURL ?? nitro?.options?.baseURL
  const orphanHtml = orphanPages.length
    ? `
      <section id="orphan-pages" class="orphan-pages">
        <h2>Orphan Pages (${orphanPages.length})</h2>
        <p class="orphan-description">These prerendered pages have no inbound internal links from other prerendered pages.</p>
        <ul class="orphan-list">
          ${orphanPages.map((route) => {
            const href = prefixAppBase(route, appBaseURL)
            return `<li><a href="${escapeHtml(href)}">${escapeHtml(route)}</a></li>`
          }).join('\n          ')}
        </ul>
      </section>`
    : ''

  const html = htmlTemplate
    .replace('<!-- REPORT -->', () => `${reportMeta}\n${summary}\n${issueSummary}\n${tableOfContents}\n${reportHtml || '<div class="no-issues">All links are valid! 🎉</div>'}${orphanHtml}`)
    .replaceAll('<!-- SiteName -->', () => `Link Report - ${siteConfig?.name || ''}`)

  await storage.setItem('link-checker-report.html', html)
  return resolve(storageFilepath, 'link-checker-report.html')
}

async function generateMarkdownReport(reports: PathReport[], { storage, storageFilepath, totalRoutes, orphanPages = [] }: InspectionContext): Promise<string> {
  // Sort reports like a file tree (parents before children, alphabetically at each level)
  const sortedReports = [...reports].sort((a, b) => {
    const segmentsA = a.route.split('/').filter(Boolean)
    const segmentsB = b.route.split('/').filter(Boolean)
    const minLength = Math.min(segmentsA.length, segmentsB.length)

    // Compare segment by segment
    for (let i = 0; i < minLength; i++) {
      const cmp = segmentsA[i]!.localeCompare(segmentsB[i]!)
      if (cmp !== 0)
        return cmp
    }

    // If all segments match, shorter path comes first
    return segmentsA.length - segmentsB.length
  })

  // Create document header with timestamp and summary
  const timestamp = new Date().toLocaleString()
  const totalErrors = sortedReports.reduce((sum, { reports }) =>
    sum + reports.filter(r => r.error?.length).length, 0)
  const totalWarnings = sortedReports.reduce((sum, { reports }) =>
    sum + reports.filter(r => r.warning?.length).length, 0)

  const header = [
    '# Nuxt Link Checker Report',
    '',
    `**Generated:** ${timestamp}`,
    '',
    '## Summary',
    '',
    `- **Pages checked:** ${totalRoutes}`,
    `- **Pages with issues:** ${sortedReports.length}`,
    `- **Total errors:** ${totalErrors}`,
    `- **Total warnings:** ${totalWarnings}`,
    ...(orphanPages.length ? [`- **Orphan pages:** ${orphanPages.length}`] : []),
    '',
    '---',
    '',
  ].join('\n')

  // Table of contents for quick navigation
  const toc = sortedReports.map(({ route }) => `- [${route}](#${createAnchor(route)})`).join('\n')
  const reportMarkdown = sortedReports
    .map(({ route, reports }) => {
      const errors = reports.filter(r => r.error?.length).length
      const warnings = reports.filter(r => r.warning?.length).length
      const statusEmoji = errors > 0 ? '❌' : warnings > 0 ? '⚠️' : '✅'
      const statusString = [
        errors > 0 ? `${errors} error${errors > 1 ? 's' : ''}` : '',
        warnings > 0 ? `${warnings} warning${warnings > 1 ? 's' : ''}` : '',
      ].filter(Boolean).join(', ')

      // Group issues by link for better organization
      const linkIssues = new Map<string, { errors: RuleReport[], warnings: RuleReport[], textContent: string }>()

      reports.forEach((r) => {
        if ((r.error?.length || 0) + (r.warning?.length || 0) === 0)
          return

        const link = r.link!
        if (!linkIssues.has(link)) {
          linkIssues.set(link, {
            errors: [],
            warnings: [],
            textContent: r.textContent || '',
          })
        }

        const issues = linkIssues.get(link)!
        if (r.error?.length)
          issues.errors.push(...r.error)
        if (r.warning?.length)
          issues.warnings.push(...r.warning)
      })

      // Format each link's issues
      const linksMarkdown = Array.from(linkIssues.entries())
        .map(([link, issues]) => {
          const linkMd = [
            `### Link: [${truncateString(link, 60)}](${link})`,
            issues.textContent ? `> Link text: "${issues.textContent}"` : '',
            '',
          ]

          if (issues.errors.length) {
            linkMd.push('#### Errors')
            issues.errors.forEach((err) => {
              linkMd.push(`- **${err.name}:** ${err.message}`)
              if (err.fix)
                linkMd.push(`  - *Suggestion:* ${err.fixDescription}`)
            })
            linkMd.push('')
          }

          if (issues.warnings.length) {
            linkMd.push('#### Warnings')
            issues.warnings.forEach((warn) => {
              linkMd.push(`- **${warn.name}:** ${warn.message}`)
              if (warn.fix)
                linkMd.push(`  - *Suggestion:* ${warn.fixDescription}`)
            })
            linkMd.push('')
          }

          return linkMd.filter(line => line !== '').join('\n')
        })
        .join('\n')

      return [
        `## ${statusEmoji} [${route}](${route}) ${statusString ? `(${statusString})` : ''}`,
        '',
        linkIssues.size > 0
          ? linksMarkdown
          : '*No issues found on this page*',
        '',
        '<div align="right"><a href="#nuxt-link-checker-report">↑ Back to top</a></div>',
        '',
        '---',
        '',
      ].join('\n')
    })
    .join('\n')

  const orphanMarkdown = orphanPages.length
    ? [
        '## Orphan Pages',
        '',
        'These prerendered pages have no inbound internal links from other prerendered pages.',
        '',
        ...orphanPages.map(route => `- ${formatMarkdownCodeSpan(route)}`),
        '',
      ].join('\n')
    : ''

  const markdownSections = [
    header,
    '## Table of Contents',
    '',
    toc,
    '',
    '---',
    '',
    reportMarkdown,
  ]
  if (orphanMarkdown) {
    markdownSections.push(orphanMarkdown)
  }

  const markdown = markdownSections.join('\n')

  await storage.setItem('link-checker-report.md', markdown)
  return resolve(storageFilepath, 'link-checker-report.md')
}

const HTML_ESCAPE_RE = /[&<>"']/g
const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;',
}

function escapeHtml(text: string): string {
  return text.replace(HTML_ESCAPE_RE, ch => HTML_ESCAPE_MAP[ch]!)
}

const BACKTICK_RUN_RE = /`+/g
const LINE_BREAK_RE = /[\r\n]/g

function formatMarkdownCodeSpan(text: string): string {
  const sanitized = text.replace(LINE_BREAK_RE, ch => ch === '\r' ? '%0D' : '%0A')
  let maxRun = 0
  for (const match of sanitized.matchAll(BACKTICK_RUN_RE)) {
    if (match[0].length > maxRun)
      maxRun = match[0].length
  }
  const fence = '`'.repeat(maxRun + 1)
  const needsPadding = sanitized.startsWith('`') || sanitized.endsWith('`') || (sanitized.startsWith(' ') && sanitized.endsWith(' ') && sanitized.trim().length > 0)
  return needsPadding ? `${fence} ${sanitized} ${fence}` : `${fence}${sanitized}${fence}`
}

const nonWordRe = /[^\w\s-]/g
const whitespaceRe = /\s+/g
const multiDashRe = /-+/g

// Helper function to create GitHub-compatible anchor links
function createAnchor(text: string): string {
  return text
    .toLowerCase()
    .replace(nonWordRe, '')
    .replace(whitespaceRe, '-')
    .replace(multiDashRe, '-')
}

async function generateJsonReport(reports: PathReport[], { storage, storageFilepath }: InspectionContext): Promise<string> {
  const filteredReports = reports
    .map(report => ({
      ...report,
      reports: report.reports.filter(r => r.error?.length || r.warning?.length),
    }))
    .filter(report => report.reports.length > 0)

  const json = JSON.stringify(filteredReports, null, 2)
  await storage.setItem('link-checker-report.json', json)
  return resolve(storageFilepath, 'link-checker-report.json')
}
