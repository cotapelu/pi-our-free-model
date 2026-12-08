import { createRoot } from 'react-dom/client'
import { createElement as h } from 'react'
import { Shell } from './pages/Shell'
import { api, setApiBase } from './api'
import { initI18n, i18n } from './i18n'

// Set the API base URL
setApiBase('/api/management')

// Initialize i18n and render
async function start() {
  await initI18n()

  // Get locale from document or i18n
  const locale = document.documentElement.lang || i18n.language || 'vi'

  // Create translation function
  const t = (key: string, options?: any) => i18n.t(key, options)

  // Create root and render
  const container = document.getElementById('root')
  if (!container) {
    throw new Error('Root element not found')
  }

  const root = createRoot(container)
  root.render(h(Shell, { t, locale }))
}

start().catch(console.error)