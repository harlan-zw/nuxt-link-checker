import type { NuxtDevtoolsHostClient } from '@nuxt/devtools-kit/types'
import type { NuxtApp } from 'nuxt/app'
import type { UnwrapRef } from 'vue'
import type { useRoute } from '#imports'
import type { LinkInspectionResult } from '../../../types'
import type { NuxtLinkCheckerClient } from '../../types'
import { useLocalStorage } from '@vueuse/core'
import { computed, createApp, h, ref, unref } from 'vue'
import { useRuntimeConfig } from '#imports'
import { createFilter } from '../../../shared/sharedUtils'
import Main from './Main.vue'
import { linkDb } from './state'

// text content with the alt text of images, as search engines and screen readers read link text
function linkText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE)
    return node.textContent || ''
  if (node instanceof HTMLImageElement)
    return ` ${node.alt} `
  return Array.from(node.childNodes, linkText).join('')
}

function resolvePathsForEl(el: Element): string[] {
  const parents = []
  let parent: HTMLElement | null = el.parentElement
  while (parent) {
    parents.push(parent)
    if (parents.length > 5)
      break
    parent = parent.parentElement
  }
  return [
    el.getAttribute('data-v-inspector')?.split(':')?.[0] || false,
    ...new Set(parents.map(p => p.getAttribute('data-v-inspector')?.split(':')?.[0] || false)),
  ].filter(Boolean) as string[]
}

export async function setupLinkCheckerClient({ nuxt, route }: { nuxt: NuxtApp, route: ReturnType<typeof useRoute> }): Promise<void> {
  let queue: { link: string, paths: string[], textContent: string, role: string }[] = []
  let queueWorkerTimer: any
  const inspectionEls = ref<UnwrapRef<NuxtLinkCheckerClient['inspectionEls']>>([])
  const highlightedLink = ref<string | null>(null)
  const visibleLinks = new Set<string>()
  let lastIds: string[] = []
  let elMap: Record<string, Element[]> = {}
  let startQueueIdleId: number
  let startQueueTimeoutId: number | false
  const showInspections = useLocalStorage('nuxt-link-checker:show-inspections', true)

  const runtimeConfig = useRuntimeConfig().public['nuxt-link-checker'] || {} as any
  const filter = createFilter({
    exclude: runtimeConfig.excludeLinks || [],
  })
  const pageFilter = createFilter({
    exclude: runtimeConfig.excludePages || [],
  })

  const client: NuxtLinkCheckerClient = {
    isWorkingQueue: false,
    isStarted: false,
    scanLinks() {
      elMap = {}
      visibleLinks.clear()
      if (!pageFilter(route.path))
        return
      // read the whole document as the build scan does: #__nuxt itself and teleported elements are link targets too
      lastIds = [...new Set(Array.from(document.querySelectorAll('[id]'), el => el.id))]
      Array.from(document.querySelectorAll('#__nuxt a'), el => ({ el, link: el.getAttribute('href')! }))
        .forEach(({ el, link: href }) => {
          // queue an anchor without an href as an empty link, as the build scan does, so no-missing-href can report it
          const link = href || ''
          // an anchor with role="button" needs no href
          if (!link && el.getAttribute('role') === 'button')
            return
          if (link && !filter(link))
            return
          visibleLinks.add(link)
          elMap[link] = elMap[link] || []
          if (elMap[link].includes(el))
            return
          elMap[link].push(el)
          const paths = resolvePathsForEl(el)

          const payload = linkDb.value[route.path]?.find(d => d.link === link)
          // if we have a payload or its already queued, skip
          if (payload || queue.some(q => q.link === link)) {
            client.maybeAttachEls(payload)
            return
          }
          queue.push({
            link: link!,
            role: el.getAttribute('role') || '',
            textContent: (linkText(el).replace(/\s+/g, ' ').trim() || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim(),
            paths,
          })
        })
      client.broadcast('updated')
    },
    startQueueWorker() {
      client.stopQueueWorker()
      async function workQueue(): Promise<void> {
        if (queue.length <= 0) {
          client.stopQueueWorker()
          return
        }
        // we want to pop the next 50 items in the queue and inspect them
        const tasks = []
        while (tasks.length < 50 && queue.length > 0)
          tasks.push(queue.pop())
        if (!tasks.length) {
          client.stopQueueWorker()
          return
        }
        client.isWorkingQueue = true
        linkDb.value[route.path] = linkDb.value[route.path] || []
        // create a fetch for the tasks
        const payloads = await $fetch<any[]>('/__link-checker__/inspect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: {
            tasks,
            ids: lastIds,
            path: route.path,
          },
        })
        payloads.forEach((payload: LinkInspectionResult) => {
          if (!payload)
            return
          linkDb.value[route.path]!.push(payload)
          client.maybeAttachEls(payload)
        })
        client.broadcast('queueWorking', { queueLength: queue.length })
        queueWorkerTimer = setTimeout(workQueue, 200)
      }
      workQueue()
    },
    maybeAttachEls(payload?: LinkInspectionResult) {
      // must not pass
      if (!payload || payload.passes)
        return
      const els = elMap?.[payload.link] || []
      for (const el of els)
        client.inspectionEls.value.push({ ...unref(payload), el })
    },
    stopQueueWorker() {
      if (client.isWorkingQueue) {
        queue = []
        client.isWorkingQueue = false
        if (queueWorkerTimer)
          clearTimeout(queueWorkerTimer)
      }
    },
    broadcast(event: string, payload?: any) {
      if (!import.meta.hot) {
        console.warn('No hot context')
        return
      }
      try {
        import.meta.hot.send(`nuxt-link-checker:${event}`, payload)
      }
      catch (error) {
        console.warn(`[nuxt-link-checker] Failed to send HMR event "${event}".`, error)
      }
    },
    openDevtoolsToLink(link: string) {
      const host = (window as Window & { __NUXT_DEVTOOLS_HOST__?: NuxtDevtoolsHostClient }).__NUXT_DEVTOOLS_HOST__
      if (!host)
        return
      host.devtools.navigate(`/modules/custom-nuxt-link-checker?link=${encodeURIComponent(link)}`)
      client.broadcast('filter', { link })
    },
    reset(hard: boolean) {
      // clear db
      if (hard)
        linkDb.value = {}
      client.inspectionEls.value = []
      client.restart()
    },
    restart() {
      if (startQueueIdleId)
        cancelIdleCallback(startQueueIdleId)
      // debounce to add to idle callback
      startQueueIdleId = requestIdleCallback(() => {
        client.stopQueueWorker()
        // debounce for 500ms
        if (!startQueueTimeoutId) {
          startQueueTimeoutId = window.setTimeout(() => {
            client.scanLinks()
            client.startQueueWorker()
            startQueueTimeoutId = false
          }, 250)
        }
      })
    },
    start() {
      if (client.isStarted)
        return
      client.isStarted = true
      // attach reactivity
      if (import.meta.hot) {
        import.meta.hot.on('nuxt-link-checker:reset', () => {
          client.reset(true)
        })
        import.meta.hot.on('nuxt-link-checker:scroll-to-link', (link) => {
          const inspection = inspectionEls.value.find(i => i.link === link)
          if (inspection) {
            inspection.el.scrollIntoView({
              behavior: 'smooth',
            })
            highlightedLink.value = inspection.link
            setTimeout(() => {
              highlightedLink.value = null
            }, 5000)
          }
        })
        import.meta.hot.on('nuxt-link-checker:live-inspections', ({ enabled }) => {
          showInspections.value = enabled
        })
        import.meta.hot.on('vite:afterUpdate', (ctx) => {
          if (ctx.updates.some(c => c.type === 'js-update'))
            client.reset(true)
        })
      }

      // watch the body for changes
      const observer = new MutationObserver(() => {
        client.reset(false)
      })
      observer.observe(document.querySelector('#__nuxt')!, {
        childList: true,
        subtree: true,
        // we only care if links are added, removed or updated
        attributeFilter: ['href'],
      })

      const holder = document.createElement('div')
      holder.id = 'nuxt-link-checker-container'
      holder.setAttribute('data-v-inspector-ignore', 'true')
      document.body.appendChild(holder)

      const app = createApp({
        render: () => h(Main, { client, inspections: client.inspectionEls, highlightedLink }),
      })
      app.mount(holder)

      client.restart()
    },
    visibleLinks,
    inspectionEls,
    linkDb: computed(() => linkDb.value[route.path] || []),
    showInspections,
  }

  if (nuxt.vueApp._instance)
    nuxt.vueApp._instance.appContext.provides.linkChecker = client

  // don't start until we open the tab
  if (import.meta.hot) {
    import.meta.hot.on('nuxt-link-checker:connected', () => {
      client.start()
    })
  }
}
