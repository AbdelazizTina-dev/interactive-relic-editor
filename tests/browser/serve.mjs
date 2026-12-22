// A static server that applies dist/_headers, so tests run under the real security policy.
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

const dist = join(import.meta.dirname, '../../dist')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' }

const rules = []
for (const line of readFileSync(join(dist, '_headers'), 'utf8').split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue
  if (!line.startsWith(' ')) rules.push({ path: line.trim(), set: [], drop: [] })
  else if (line.trim().startsWith('!')) rules.at(-1).drop.push(line.trim().slice(1).trim())
  else rules.at(-1).set.push([line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()])
}

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = join(dist, normalize(path === '/' ? '/index.html' : path))
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end('not found')
  for (const r of rules) {
    const hit = r.path.endsWith('*') ? path.startsWith(r.path.slice(0, -1)) : path === r.path
    if (!hit) continue
    r.drop.forEach((h) => res.removeHeader(h))
    r.set.forEach(([k, v]) => res.setHeader(k, v))
  }
  res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
  res.end(readFileSync(file))
}).listen(Number(process.argv[2] ?? 4187), '127.0.0.1')
