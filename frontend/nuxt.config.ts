import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ssr: false,
  modules: ['@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      title: 'TTS Reader · AI 多角色有聲書閱讀器',
      meta: [
        { name: 'theme-color', content: '#5f4b32' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
        { rel: 'apple-touch-icon', href: '/icon.svg' }
      ]
    }
  },
  runtimeConfig: {
    // 【前後端對接點 ①】後端 FastAPI 的位址。
    // 前端所有後端呼叫（/api/v1/acsm/*、/api/v1/tts*、/api/v1/llm/*）都以此為前綴，
    // 程式裡用 useRuntimeConfig().public.acsmApiBase 取得。
    public: { acsmApiBase: 'http://localhost:8000' }
  }
})
