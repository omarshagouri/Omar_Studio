import { defineConfig } from '@playwright/test'

const publicOrigin = process.env.OMAR_WEB_TEST_ORIGIN
const pagesDirectory = process.env.OMAR_PAGES_DIR

export default defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL: publicOrigin ?? 'http://127.0.0.1:4173',
    launchOptions: { executablePath: process.env.OMAR_CHROMIUM },
  },
  webServer: publicOrigin ? undefined : {
    command: pagesDirectory
      ? 'python3 -m http.server 4173 --bind 127.0.0.1 --directory "$OMAR_PAGES_DIR"'
      : 'npx expo serve dist/web --port 4173',
    url: 'http://127.0.0.1:4173',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 }, colorScheme: 'light' } },
    { name: 'compact', use: { viewport: { width: 375, height: 750 }, colorScheme: 'dark' } },
  ],
})
