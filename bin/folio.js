#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const isMcp = process.argv.includes('--mcp')

async function runMcp() {
  const serverPath = path.join(root, 'dist-electron/mcp.js')
  if (existsSync(serverPath)) {
    const { startFolioMcpServer } = await import('../dist-electron/mcp.js')
    await startFolioMcpServer()
    return
  }

  const electronCandidate = path.join(root, 'node_modules/.bin/electron')
  const electronBin = existsSync(electronCandidate) ? electronCandidate : 'electron'
  const child = spawn(electronBin, [root, '--mcp'], { stdio: 'inherit' })
  child.on('error', error => { console.error(error.message); process.exitCode = 1 })
  child.on('exit', code => { process.exitCode = code ?? 1 })
}

function runGui() {
  const electronCandidate = path.join(root, 'node_modules/.bin/electron')
  const electronBin = existsSync(electronCandidate) ? electronCandidate : 'electron'
  const args = [root, ...process.argv.slice(2)]
  const child = spawn(electronBin, args, { stdio: 'inherit' })
  child.on('error', error => { console.error(error.message); process.exitCode = 1 })
  child.on('exit', code => { process.exitCode = code ?? 1 })
}

if (isMcp) {
  runMcp().catch((err) => {
    console.error('Failed to start Folio MCP server:', err)
    process.exit(1)
  })
} else {
  runGui()
}
