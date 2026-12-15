import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, chmod } from 'node:fs/promises'
import { createServer } from 'vite'

const platform = { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform]
const arch = platform === 'win' && process.arch === 'arm64' ? 'x64' : process.arch === 'arm' ? 'armhf' : process.arch
const binary = `bin/neutralino-${platform}_${arch}${platform === 'win' ? '.exe' : ''}`

// Match the CLI's executable permission setup for freshly downloaded binaries.
try {
  await access(binary)
  if (platform !== 'win') await chmod(binary, 0o755)
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  throw new Error('Missing ' + binary + '. Run npx neu update before npm run dev.')
}

// Keep Vite and the desktop window in one lifecycle, including IDE restarts.
const server = await createServer({
  server: { host: '127.0.0.1', strictPort: false },
  plugins: [{
    name: 'smart-floor-desktop',
    // Neutralino injects the globals before page scripts, without touching index.html.
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace(/<script src="(?:http:\/\/localhost:\d+)?\/__neutralino_globals\.js"><\/script>/, '')
    }
  }]
})
try {
  server.ws.on('smart-floor:ready', () => console.log('Smart Floor desktop workspace ready.'))
  await server.listen()
  server.printUrls()
  const url = server.resolvedUrls.local[0]
  if (!url) throw new Error('Vite did not provide a local URL')
  const desktop = spawn(binary, [
    '--load-dir-res', '--path=.', '--window-inject-globals=true',
    '--window-enable-inspector=true', '--window-icon=/public/icon.png', `--url=${url}`
  ], { stdio: 'inherit' })
  const stop = () => desktop.kill()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const [code] = await once(desktop, 'exit')
  process.exitCode = code ?? 0
} finally {
  await server.close()
}
