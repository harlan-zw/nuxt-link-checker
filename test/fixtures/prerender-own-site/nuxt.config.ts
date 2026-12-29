import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  modules: [
    '../../../src/module',
  ],

  site: {
    url: 'https://example.invalid',
  },

  nitro: {
    preset: 'static',
    prerender: {
      routes: ['/'],
      crawlLinks: false,
    },
  },

  linkChecker: {
    fetchRemoteUrls: false,
    report: {
      json: true,
    },
  },

  compatibilityDate: '2025-01-20',
})
