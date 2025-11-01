import type { NextApiRequest, NextApiResponse } from 'next'
import { chromium } from 'playwright'
import * as cheerio from 'cheerio'

interface RouteResult {
  url: string
  status: 'ok' | 'missing' | 'stale'
  localhostStatus?: number
  liveStatus?: number
  redirectedTo?: string
}

// --- Smart Crawl ---
export async function smartCrawl(baseUrl: string, maxDepth = 4, maxPages = 1000) {
  const context = await chromium.launchPersistentContext('', {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  })

  const page = await context.newPage()
  const visited = new Set<string>()
  const toVisit = new Set<string>(['/'])
  const found: string[] = []

  while (toVisit.size && visited.size < maxPages) {
    const [nextPath] = toVisit
    toVisit.delete(nextPath)
    visited.add(nextPath)

    const url = new URL(nextPath, baseUrl).href
    console.log('🌐 Visiting', url)

    try {
      const response = await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      })

      const status = response?.status() ?? 0

      // ✅ Follow redirect manually (301/302)
      if (status >= 300 && status < 400) {
        const location = response?.headers()['location']
        if (location) {
          const redirectedTo = new URL(location, baseUrl).href
          console.log(`↪️ Redirected: ${url} → ${redirectedTo}`)
          try {
            await page.goto(redirectedTo, { waitUntil: 'domcontentloaded', timeout: 20000 })
          } catch (err) {
            console.warn('⚠️ Redirect target failed', redirectedTo)
          }
        }
      }

      await page.waitForTimeout(1000)

      const links = await page.$$eval('a,[data-href],[data-link]', (els) =>
        els
          .map(
            (el) =>
              el.getAttribute('href') ||
              el.getAttribute('data-href') ||
              el.getAttribute('data-link')
          )
          .filter(Boolean)
      )

      for (const link of links) {
        try {
          const u = new URL(link!, baseUrl)
          if (!u.hostname.includes(new URL(baseUrl).hostname)) continue
          const pathname = u.pathname
          if (
            !visited.has(pathname) &&
            !pathname.match(/\.(jpg|jpeg|png|svg|js|css|pdf|webp|gif)$/) &&
            !pathname.includes('#')
          ) {
            toVisit.add(pathname)
            found.push(pathname)
          }
        } catch {}
      }
    } catch (err) {
      console.warn('❌ Failed to visit', url, err instanceof Error ? err.message : err)
      if (nextPath === '/') {
        console.log('🔁 Falling back to static crawl of homepage HTML...')
        try {
          const res = await fetch(baseUrl)
          const html = await res.text()
          const $ = cheerio.load(html)
          $('a[href^="/"]').each((_, el) => {
            const href = $(el).attr('href')
            if (href && !visited.has(href)) toVisit.add(href)
          })
        } catch {}
      }
    }
  }

  await context.close()
  return Array.from(new Set(found))
}

// --- API Handler ---
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { baseUrl, localBase } = req.body
    if (!baseUrl) return res.status(400).json({ error: 'Missing baseUrl' })
    const localHost = localBase || 'http://localhost:3000'

    console.log('🕷️ Starting smart crawl for', baseUrl)
    const urls = await smartCrawl(baseUrl, 4, 500)

    const results: RouteResult[] = []

    await Promise.all(
      urls.map(async (path) => {
        let localhostStatus = 0
        let liveStatus = 0
        let redirectedTo: string | undefined

        // ✅ helper for redirect-aware fetch
        async function checkStatus(base: string) {
          try {
            const res = await fetch(`${base}${path}`, { redirect: 'manual' })
            if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
              const redirected = new URL(res.headers.get('location')!, base).href
              const follow = await fetch(redirected)
              redirectedTo = redirected
              return follow.status
            }
            return res.status
          } catch {
            return 0
          }
        }

        localhostStatus = await checkStatus(localHost)
        liveStatus = await checkStatus(baseUrl)

        let status: RouteResult['status'] = 'ok'
        if (localhostStatus === 200) status = 'ok'
        else if (liveStatus && liveStatus !== 200) status = 'stale'
        else if (liveStatus === 0) status = 'missing'
        else status = 'ok'

        results.push({ url: path, status, localhostStatus, liveStatus, redirectedTo })
      })
    )

    // Group by top-level path
    const groups: Record<string, RouteResult[]> = {}
    for (const r of results) {
      const match = r.url.match(/^\/[^/]+\//)
      const base = match ? match[0] : '/'
      if (!groups[base]) groups[base] = []
      groups[base].push(r)
    }

    res.status(200).json({ groups })
  } catch (err: any) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
}
