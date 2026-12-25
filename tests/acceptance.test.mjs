// Drives the built executable from outside: UPSTREAM_EXECUTABLE, or dist/upstream(.exe).
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const executable =
  process.env.UPSTREAM_EXECUTABLE ??
  fileURLToPath(new URL(`../dist/upstream${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url))

const SERVER = `
import { writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
const checkout = path.basename(process.cwd())
console.log('stdout from ' + checkout)
console.error('stderr from ' + checkout)
const server = http.createServer(async (req, res) => {
  if (req.url === '/crash') process.exit(3)
  if (req.url === '/drop') return req.socket.destroy()
  if (req.url === '/hang') return
  if (req.url === '/slow') await new Promise((resolve) => setTimeout(resolve, 1500))
  let body = ''
  for await (const chunk of req) body += chunk
  if (req.url === '/fail') res.statusCode = 500
  res.end(JSON.stringify({ from: checkout, pid: process.pid, host: req.headers.host, body }))
})
server.on('upgrade', (req, socket) => {
  socket.write('HTTP/1.1 101 Switching Protocols\\r\\nConnection: Upgrade\\r\\nUpgrade: websocket\\r\\n\\r\\n')
  socket.pipe(socket)
})
process.on('SIGTERM', () => setTimeout(() => {
  writeFileSync('cleaned-up', '')
  process.exit()
}, 300))
setTimeout(() => server.listen(Number(process.env.PORT), '127.0.0.1'), 400)
`

const flowConfig = (dev) =>
  `{name: shop, namespace: acme, groups: {scope: namespace}, services: {api: {command: "node server.mjs", fallback: "${dev}", groups: [checkout]}}}\n`
const blockConfig = (dev) => `name: billing
namespace: acme
groups:
  scope: namespace
services:
  api:
    command: node server.mjs
    fallback: ${dev}
    groups:
      - checkout
`

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd, stdio: 'pipe' })

let root
let dev
let devRequests = []
let runtime
let ready
let shop
let feature
let billing

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until(what, check) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    const value = await check()
    if (value) return value
    await sleep(25)
  }
  throw new Error(`Timed out waiting until ${what}`)
}

function request(port, { method = 'GET', target = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers, agent: false }, async (res) => {
      let text = ''
      for await (const chunk of res) text += chunk
      resolve({ status: res.statusCode, headers: res.headers, text })
    })
    req.setTimeout(10_000, () => req.destroy(new Error(`${method} ${target} timed out`)))
    req.on('error', reject)
    req.end(body)
  })
}

const api = (target, options) => request(ready.port, { target, ...options })
const snapshot = async () => JSON.parse((await api('/api/snapshot')).text)
const instance = async (id) => (await snapshot()).instances.find((i) => i.id === id)
const visit = (id, target = '/', options = {}) =>
  request(ready.gatewayPort, { target, ...options, headers: { host: `${id}.localhost:${ready.gatewayPort}`, ...options.headers } })
const act = (id, action) => api(`/api/instances/${id}/${action}`, { method: 'POST' })
const running = (id) => until(`${id} is running`, async () => {
  const i = await instance(id)
  return i.process.status === 'running' && i
})
const cli = (...args) =>
  new Promise((resolve) => {
    execFile(executable, [...args, '--port', String(ready.port)], { timeout: 15_000 }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, stdout, stderr }))
  })

before(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'upstream-')))
  dev = http.createServer((req, res) => {
    devRequests.push(`${req.method} ${req.url}`)
    res.end(JSON.stringify({ from: 'dev', host: req.headers.host }))
  })
  await new Promise((resolve) => dev.listen(0, '127.0.0.1', resolve))
  const devUrl = `http://127.0.0.1:${dev.address().port}`
  for (const [name, config] of [['shop', flowConfig(devUrl)], ['billing', blockConfig(devUrl)]]) {
    const repo = path.join(root, name)
    await mkdir(repo)
    await writeFile(path.join(repo, 'upstream.yaml'), config)
    await writeFile(path.join(repo, 'server.mjs'), SERVER)
    git(repo, 'init', '-q', '-b', 'main')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'Start')
  }
  git(path.join(root, 'shop'), 'worktree', 'add', '-q', '-b', 'feature', path.join(root, 'shop feature'))

  runtime = spawn(executable, ['ui', path.join(root, 'shop feature'), '--port', '0', '--gateway-port', '0', '--json'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let errors = ''
  runtime.stderr.on('data', (chunk) => { errors += chunk })
  ready = await new Promise((resolve, reject) => {
    let out = ''
    runtime.stdout.on('data', (chunk) => {
      out += chunk
      if (out.includes('\n')) resolve(JSON.parse(out.split('\n')[0]))
    })
    runtime.on('exit', () => reject(new Error(`Upstream ended early: ${errors}`)))
    runtime.on('error', reject)
  })
}, { timeout: 30_000 })

after(async () => {
  runtime?.kill('SIGKILL')
  dev?.closeAllConnections()
  dev?.close()
  if (root) await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
})

const timed = (name, ...rest) => test(name, { timeout: 15_000, ...(rest.length > 1 && rest[0]) }, rest.at(-1))

timed('a worktree path registers its repository, and the command line adds another', async () => {
  const added = await cli('add', path.join(root, 'billing'), '--json')
  assert.equal(added.code, 0, added.stderr)
  const s = JSON.parse(added.stdout)
  assert.deepEqual(s.repositories.map((r) => [r.name, r.namespace, r.checkouts.length]), [['shop', 'acme', 2], ['billing', 'acme', 1]])
  assert.deepEqual(s.repositories[0].checkouts.map((c) => [c.branch, c.isMain]), [['main', true], ['feature', false]])
  assert.deepEqual(s.groups.map((g) => g.id), ['namespace:acme/checkout'])
  assert.equal(new Set(s.instances.map((i) => i.url)).size, 3)
  const id = (repo, n) => s.instances.find((i) => i.checkoutId === s.repositories[repo].checkouts[n].id).id
  shop = id(0, 0)
  feature = id(0, 1)
  billing = id(1, 0)
  assert.match(feature, /^api-shop-feature-[0-9a-f]{8}$/)
})

timed('dev serves a URL until the local process is ready', async () => {
  const first = await visit(shop)
  assert.equal(first.headers['x-upstream-target'], 'dev')
  assert.deepEqual(JSON.parse(first.text), { from: 'dev', host: `127.0.0.1:${dev.address().port}` })
  const started = JSON.parse((await act(shop, 'start')).text)
  assert.equal(started.process.status, 'starting')
  assert.equal(started.target.kind, 'dev')
  assert.equal((await visit(shop)).headers['x-upstream-target'], 'dev')
  await running(shop)
  const local = await visit(shop)
  assert.equal(local.headers['x-upstream-target'], 'local')
  assert.deepEqual([JSON.parse(local.text).from, JSON.parse(local.text).host], ['shop', `${shop}.localhost:${ready.gatewayPort}`])
})

timed('two worktrees of one service and a second repository run at once', async () => {
  await Promise.all([...[1, 2, 3, 4].map(() => act(feature, 'start')), act(billing, 'start')])
  await Promise.all([running(feature), running(billing)])
  const answers = await Promise.all([shop, feature, billing].map(async (id) => JSON.parse((await visit(id)).text)))
  assert.deepEqual(answers.map((a) => a.from), ['shop', 'shop feature', 'billing'])
  assert.equal(new Set(answers.map((a) => a.pid)).size, 3)
  const log = await cli('logs', feature)
  assert.equal(log.stdout.match(/stdout from shop feature/g).length, 1)
})

timed('a local error or a dropped connection never reaches dev', async () => {
  devRequests = []
  const failed = await visit(shop, '/fail', { method: 'POST', body: 'order' })
  assert.deepEqual([failed.status, failed.headers['x-upstream-target'], JSON.parse(failed.text).body], [500, 'local', 'order'])
  const dropped = await visit(shop, '/drop', { method: 'POST', body: 'order' })
  assert.deepEqual([dropped.status, dropped.headers['x-upstream-target']], [502, 'local'])
  assert.deepEqual(devRequests, [])
})

timed('large bodies and many requests at once pass through', async () => {
  const body = 'x'.repeat(3_000_000)
  assert.equal(JSON.parse((await visit(shop, '/', { method: 'POST', body })).text).body.length, body.length)
  const many = await Promise.all(Array.from({ length: 100 }, () => visit(shop)))
  assert.ok(many.every((r) => r.status === 200 && r.headers['x-upstream-target'] === 'local'))
})

timed('clients that leave or stay silent give their connections back', async () => {
  const open = (text) => {
    const socket = net.connect({ port: ready.gatewayPort, host: '127.0.0.1', allowHalfOpen: true })
    socket.on('error', () => {})
    socket.resume()
    socket.write(text)
    return socket
  }
  const head = (target) => `GET ${target} HTTP/1.1\r\nHost: ${shop}.localhost\r\n\r\n`
  const left = Array.from({ length: 60 }, () => open(head('/hang')))
  await sleep(200)
  for (const socket of left) socket.destroy()
  const answered = Array.from({ length: 60 }, () => open(head('/')))
  try {
    assert.equal((await visit(shop)).status, 200)
  } finally {
    for (const socket of answered) socket.destroy()
  }
})

timed('a client that finishes sending early still gets a slow response', async () => {
  const body = 'order'
  const text = await new Promise((resolve, reject) => {
    const socket = net.connect({ port: ready.gatewayPort, host: '127.0.0.1', allowHalfOpen: true })
    let received = ''
    socket.on('data', (chunk) => { received += chunk })
    socket.on('error', reject)
    socket.on('end', () => {
      socket.destroy()
      resolve(received)
    })
    socket.end(`POST /slow HTTP/1.1\r\nHost: ${shop}.localhost\r\nContent-Length: ${body.length}\r\n\r\n${body}`)
  })
  assert.match(text, /^HTTP\/1\.1 200 /)
  assert.match(text, /"body":"order"/)
})

timed('a client that finishes sending gets an answer even if its service never gives one', async () => {
  const began = Date.now()
  const text = await new Promise((resolve, reject) => {
    const socket = net.connect({ port: ready.gatewayPort, host: '127.0.0.1', allowHalfOpen: true })
    let received = ''
    socket.on('data', (chunk) => { received += chunk })
    socket.on('error', reject)
    socket.on('end', () => {
      socket.destroy()
      resolve(received)
    })
    socket.end(`GET /hang HTTP/1.1\r\nHost: ${shop}.localhost\r\n\r\n`)
  })
  assert.match(text, /^HTTP\/1\.1 502 /)
  assert.match(text, /x-upstream-target: local/)
  assert.ok(Date.now() - began < 8000)
})

timed('an upgraded connection carries bytes both ways', async () => {
  const socket = net.connect(ready.gatewayPort, '127.0.0.1')
  try {
    let text = ''
    socket.on('data', (chunk) => {
      text += chunk
      if (text.endsWith('\r\n\r\n')) socket.write('ping')
    })
    socket.write(`GET /socket HTTP/1.1\r\nHost: ${shop}.localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`)
    await until('the echo arrives', () => text.endsWith('ping'))
    assert.match(text, /^HTTP\/1\.1 101 /)
    assert.match(text, /x-upstream-target: local/)
  } finally {
    socket.destroy()
  }
})

timed('logs keep stdout and stderr apart and follow new lines', async () => {
  const log = await cli('logs', shop)
  assert.equal(log.stdout.trim(), 'stdout from shop')
  assert.equal(log.stderr.trim(), 'stderr from shop')
  const child = spawn(executable, ['logs', billing, '--follow', '--port', String(ready.port)])
  try {
    let out = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    await until('the first line arrives', () => out.includes('stdout from billing'))
    await act(billing, 'restart')
    await until('the line of the new process arrives', () => out.match(/stdout from billing/g).length === 2)
  } finally {
    child.kill()
  }
})

timed('stopping one worktree returns only that URL to dev', async () => {
  const { pid } = (await instance(shop)).process
  const stopped = await cli('stop', shop, '--json')
  assert.deepEqual(JSON.parse(stopped.stdout).process, { status: 'stopped' })
  assert.equal(alive(pid), false)
  assert.equal(JSON.parse((await visit(shop)).text).from, 'dev')
  assert.equal(JSON.parse((await visit(feature)).text).from, 'shop feature')
  assert.match((await cli('status')).stdout, /served by local/)
})

timed('commands that race with a start never wedge a service', async () => {
  for (let round = 0; round < 15; round += 1) {
    const answers = await Promise.all([act(shop, 'restart'), act(shop, 'restart'), act(shop, 'start'), act(shop, 'stop')])
    assert.ok(answers.every((a) => a.status === 200))
    const stopped = await act(shop, 'stop')
    assert.equal(JSON.parse(stopped.text).process.status, 'stopped')
  }
  await act(shop, 'start')
  await running(shop)
  await act(shop, 'stop')
})

timed('stopping asks a service behind a shell to end first', { skip: process.platform === 'win32' && 'Windows ends the job at once' }, async () => {
  const mark = path.join(root, 'shop', 'cleaned-up')
  await rm(mark, { force: true })
  const file = path.join(root, 'shop', 'upstream.yaml')
  const config = await readFile(file, 'utf8')
  await writeFile(file, config.replace('node server.mjs', 'true && node server.mjs; true'))
  await cli('refresh')
  await act(shop, 'start')
  await running(shop)
  await act(shop, 'stop')
  await readFile(mark)
  await writeFile(file, config)
  await cli('refresh')
})

timed('a crash is reported and returns the URL to dev', async () => {
  assert.equal((await visit(feature, '/crash')).status, 502)
  const crashed = await until('the exit is seen', async () => {
    const i = await instance(feature)
    return i.process.status === 'exited' && i
  })
  assert.equal(crashed.process.exitCode, 3)
  assert.equal((await visit(feature)).headers['x-upstream-target'], 'dev')
})

timed('a broken configuration file is reported and leaves its process running', async () => {
  await running(billing)
  await writeFile(path.join(root, 'billing', 'upstream.yaml'), 'name: billing\nservices: 3\n')
  const s = JSON.parse((await cli('refresh', '--json')).stdout)
  assert.match(s.repositories[1].checkouts[0].problem, /upstream\.yaml/)
  assert.equal(JSON.parse((await visit(billing)).text).from, 'billing')
})

timed('other websites and unknown names are refused', async () => {
  const url = `/api/instances/${shop}/start`
  const own = `127.0.0.1:${ready.port}`
  for (const headers of [
    { origin: 'http://evil.example' },
    { origin: 'null' },
    { host: `evil.example:${ready.port}` },
    { host: `${shop}.localhost:${ready.port}` },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site', origin: `http://${own}` },
  ]) {
    assert.equal((await api(url, { method: 'POST', headers })).status, 403, JSON.stringify(headers))
  }
  assert.equal((await instance(shop)).process.status, 'stopped')
  assert.equal((await visit('unknown')).status, 404)
  const missing = await cli('start', 'unknown')
  assert.equal(missing.code, 1)
  assert.match(missing.stderr, /No instance has the id unknown/)
  const notGit = await api('/api/repositories', { method: 'POST', body: JSON.stringify({ path: path.join(root, 'none') }) })
  assert.deepEqual([notGit.status, JSON.parse(notGit.text)._tag], [422, 'RepositoryError'])
})

timed('the dashboard is served from the executable', async () => {
  const page = await api('/')
  assert.match(page.text, /<title>Upstream<\/title>/)
  assert.match(page.headers['content-security-policy'], /default-src 'self'/)
  for (const file of ['/app.js', '/app.css']) assert.equal((await api(file)).status, 200)
})

timed('shutdown ends every process', async () => {
  const { pid } = (await instance(billing)).process
  const exited = new Promise((resolve) => runtime.on('exit', resolve))
  assert.equal((await cli('shutdown')).code, 0)
  assert.equal(await exited, 0)
  assert.equal(alive(pid), false)
})
