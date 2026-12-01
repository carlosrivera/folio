// Compatibility entry point for Electron invocations of the original CLI.
process.argv.splice(2, 0, '--export-pdf')
import('../dist-electron/main.js').catch(error => {
  console.error(JSON.stringify({ error: error.message }))
  process.exitCode = 1
})
