'use client'
import { useState } from 'react'
import { motion } from 'framer-motion'

interface RouteResult {
  url: string
  status: 'ok' | 'missing' | 'stale'
  localhostStatus?: number
  liveStatus?: number
}

interface GroupedResults {
  [base: string]: RouteResult[]
}

export default function Home() {
  const [baseUrl, setBaseUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [groups, setGroups] = useState<GroupedResults>({})
  const [showStaticOnly, setShowStaticOnly] = useState(false)

  async function handleCheck() {
    setLoading(true)
    setGroups({})
    const res = await fetch('/api/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl, deepCrawl: true }),
    })

    let data: any = {}
    try {
      data = await res.json()
    } catch {
      data = {}
    }

    // ✅ Ensure `groups` is always a valid object
    setGroups(data?.groups || {})
    setLoading(false)
  }

  function isStatic(url: string) {
    return url.split('/').filter(Boolean).length <= 1
  }

  function getSummary() {
    let total = 0
    let ok = 0
    let missing = 0
    let stale = 0
    Object.values(groups).forEach((urls) =>
      urls.forEach((u) => {
        total++
        if (u.status === 'ok') ok++
        if (u.status === 'missing') missing++
        if (u.status === 'stale') stale++
      })
    )
    return { total, ok, missing, stale }
  }

  function exportCSV() {
    const rows: string[] = ['URL,Status,Localhost,Live']
    Object.values(groups).forEach((urls) =>
      urls.forEach((u) => {
        rows.push(`${u.url},${u.status},${u.localhostStatus || ''},${u.liveStatus || ''}`)
      })
    )
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'creepycrawly-results.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const visibleGroups = Object.entries(groups).reduce((acc, [base, urls]) => {
    const filtered = showStaticOnly ? urls.filter((u) => isStatic(u.url)) : urls
    if (filtered.length > 0) acc[base] = filtered
    return acc
  }, {} as GroupedResults)

  const summary = getSummary()

  return (
    <main className="min-h-screen bg-[#faf6f0] text-[#3c342f] flex flex-col items-center p-8 font-sans">
      <h1 className="text-4xl font-bold mb-1 text-[#58744d]">🪲 Creepy Crawly</h1>
      <p className="mb-8 text-[#6a5c4f]">
        Check which routes from an existing site exist on localhost:3000
      </p>

      <div className="flex gap-2 mb-6">
        <input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://www.example.com"
          className="border border-[#9b7b59] rounded-xl px-4 py-2 w-80 bg-[#fffdf9] shadow-sm"
        />
        <button
          onClick={handleCheck}
          disabled={loading}
          className="bg-[#7ea172] hover:bg-[#6b8f60] text-white px-4 py-2 rounded-xl shadow-sm"
        >
          {loading ? 'Crawling...' : 'Check'}
        </button>
      </div>

      <div className="flex items-center justify-between mb-4 w-full max-w-3xl">
        <label className="flex items-center gap-2 text-[#6a5c4f]">
          <input
            type="checkbox"
            checked={showStaticOnly}
            onChange={(e) => setShowStaticOnly(e.target.checked)}
          />
          Show only static routes
        </label>

        {!loading && Object.keys(groups).length > 0 && (
          <button
            onClick={exportCSV}
            className="bg-[#9b7b59] hover:bg-[#82654c] text-white px-3 py-1 rounded-lg text-sm shadow-sm"
          >
            Export CSV
          </button>
        )}
      </div>

      {loading && (
        <div className="flex flex-col items-center mt-8">
          <motion.div
            className="text-5xl"
            animate={{ rotate: 360 }}
            transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
          >
            🐞
          </motion.div>
          <p className="mt-3 text-[#7ea172] font-medium">Crawling around the site...</p>
        </div>
      )}

      {!loading && summary.total > 0 && (
        <div className="mb-6 p-4 border border-[#d8cfc2] rounded-2xl bg-[#fffdf9] shadow-sm w-full max-w-3xl">
          <strong>Summary:</strong> {summary.total} total ·{' '}
          <span className="text-[#58744d]">{summary.ok} OK</span> ·{' '}
          <span className="text-[#9b7b59]">{summary.stale} Stale</span> ·{' '}
          <span className="text-[#b94b3c]">{summary.missing} Missing</span>
        </div>
      )}

      {!loading && Object.keys(visibleGroups).length > 0 && (
        <div className="space-y-4 w-full max-w-3xl">
          {Object.entries(visibleGroups).map(([base, urls]) => {
            const okCount = urls.filter((u) => u.status === 'ok').length
            const staleCount = urls.filter((u) => u.status === 'stale').length
            const missingCount = urls.filter((u) => u.status === 'missing').length
            const totalCount = urls.length

            // 🟢 All OK → green
            // 🟤 Some stale but no missing → stale color
            // 🔴 Any missing → red
            let color = 'text-[#58744d]'
            if (missingCount > 0) color = 'text-[#b94b3c]'
            else if (staleCount > 0) color = 'text-[#9b7b59]'

            return (
              <details
                key={base}
                open
                className="bg-[#fffdf9] border border-[#d8cfc2] rounded-2xl p-4 shadow-sm"
              >
                <summary
                  className={`cursor-pointer font-semibold flex justify-between items-center ${color}`}
                >
                  <span>{base}</span>
                  <span
                    className={`font-medium ${
                      missingCount > 0
                        ? 'text-[#b94b3c]'      // red for missing
                        : staleCount > 0
                        ? 'text-[#9b7b59]'      // brown/stale for stale
                        : 'text-[#58744d]'      // green for all ok
                    }`}
                  >
                    {okCount}/{totalCount}
                  </span>
                </summary>

                <table className="ml-4 mt-3 w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#eae3d8] text-[#6a5c4f]">
                      <th className="text-left p-1 w-2/3">URL</th>
                      <th className="text-left p-1 w-1/3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {urls.map((u) => (
                      <tr key={u.url} className="border-b border-[#f0ebe3]">
                        <td className="p-1 text-[#3c342f]">{u.url}</td>
                        <td
                          className={`p-1 font-medium ${
                            u.status === 'ok'
                              ? 'text-[#58744d]'
                              : u.status === 'missing'
                              ? 'text-[#b94b3c]'
                              : 'text-[#9b7b59]'
                          }`}
                        >
                          {u.status.toUpperCase()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )
          })}
        </div>
      )}
    </main>
  )
}
