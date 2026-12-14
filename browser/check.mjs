import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import process from 'node:process'
const [origin, version] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME })
try {
  for (const path of ['/', '/preview/']) {
    const page = await browser.newPage({ viewport: { width: path === '/' ? 1280 : 390, height: 844 } })
    const errors = []
    page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
    page.on('request', request => {
      if (request.url().startsWith('http') && new URL(request.url()).origin !== origin) errors.push('Unexpected remote request')
    })
    page.setDefaultTimeout(10000)
    await page.goto(origin + path)
    await page.getByText('Web preview · v' + version + ' · Sample data').waitFor()
    await page.getByText('AmpCoreX Control Center', {exact:true}).click()
    await page.getByText('Sample data · Offline preview').waitFor()
    await page.getByText('How winter changes EV range').waitFor()
    await page.getByText('Long-form', {exact:true}).click()
    await page.getByText('How winter changes EV range').waitFor({state:'hidden'})
    await page.getByText('A guide to home charging').waitFor()
    await page.goto(origin + path)
    await page.getByText('Settings', {exact:true}).click()
    await page.getByText('App version v' + version).waitFor()
    assert.equal(await page.locator('input[type=password]').count(), 0)
    assert.deepEqual(errors, [])
    console.log('Verified preview', path, version)
    await page.close()
  }
} finally { await browser.close() }
