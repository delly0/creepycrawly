// pages/api/check.ts
import type { NextApiRequest, NextApiResponse } from 'next'
import fetch from 'node-fetch'
import * as cheerio from 'cheerio'

interface RouteResult {
  url: string
  status: 'ok' | 'missing' | 'stale'
  localhostStatus?: number
  liveStatus?: number
}

// 🔁 Recursively crawl nested sitemaps
async function fetchAllSitemapUrls(baseUrl: string, sitemapUrl: string, seen = new Set<string>()): Promise<string[]> {
  if (seen.has(sitemapUrl)) return []
  seen.add(sitemapUrl)

  const urls: string[] = []
  try {
    const res = await fetch(sitemapUrl)
    if (!res.ok) return urls
    const xml = await res.text()

    const locMatches = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)]
    for (const match of locMatches) {
      const link = match[1]
      if (link.endsWith('.xml')) {
        const nestedUrls = await fetchAllSitemapUrls(baseUrl, link, seen)
        urls.push(...nestedUrls)
      } else {
        try {
          const path = new URL(link, baseUrl).pathname
          urls.push(path)
        } catch {}
      }
    }
  } catch (err) {
    console.error('Error fetching sitemap:', sitemapUrl, err)
  }
  return Array.from(new Set(urls))
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { baseUrl, localBase } = req.body
    if (!baseUrl) return res.status(400).json({ error: 'Missing baseUrl' })
    const localHost = localBase || 'http://localhost:3000'

    // 🌐 Recursively get all URLs
    const sitemapUrls = await fetchAllSitemapUrls(baseUrl, `${baseUrl}/sitemap.xml`)
    let urls = sitemapUrls

    if (urls.length === 0) {
      const resHome = await fetch(baseUrl)
      const html = await resHome.text()
      const $ = cheerio.load(html)
      urls = Array.from(new Set($('a[href^="/"]').map((_, el) => $(el).attr('href')).get()))
    }

    urls = Array.from(new Set(urls)).filter(Boolean)

    const results: RouteResult[] = []
    await Promise.all(
      urls.map(async (path) => {
        let localhostStatus = 0
        let liveStatus = 0

        try {
          const localRes = await fetch(`${localHost}${path}`)
          localhostStatus = localRes.status
        } catch {}

        try {
          const liveRes = await fetch(`${baseUrl}${path}`)
          liveStatus = liveRes.status
        } catch {}

        let status: RouteResult['status'] = 'ok'
        if (localhostStatus === 200) status = 'ok'
        else if (liveStatus !== 200) status = 'stale' // doesn’t exist anywhere
        else status = 'missing' // only missing locally

        results.push({ url: path, status, localhostStatus, liveStatus })
      })
    )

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
