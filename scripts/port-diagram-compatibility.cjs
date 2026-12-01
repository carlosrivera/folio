// Build the checked-in compatibility layer for Mermaid syntax extensions.
const { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
if (!process.argv[2]) throw new Error('Pass the path to Mermaid 12.0.0')
const source = path.resolve(process.argv[2])
if (require(path.join(source, 'package.json')).version !== '12.0.0') throw new Error('Expected Mermaid 12.0.0')
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve(path.join(root, 'node_modules/vite/package.json'))] }))
const outdir = path.join(root, 'src/lib/diagram/compatibility')
const { metafile } = esbuild.buildSync({
  entryPoints: { index: './dist/mermaid.core.mjs' },
  absWorkingDir: source,
  outdir,
  format: 'esm',
  bundle: true,
  splitting: true,
  minify: true,
  target: 'es2022',
  external: ['katex'],
  legalComments: 'none',
  metafile: true,
  banner: { js: '// Generated compatibility code. See public/licenses/folio-diagrams.txt.' },
})

const packages = new Set()
for (const input of Object.keys(metafile.inputs)) {
  let folder = path.dirname(path.resolve(source, input))
  while (folder !== path.dirname(folder)) {
    if (existsSync(path.join(folder, 'package.json'))) {
      packages.add(realpathSync(folder))
      break
    }
    folder = path.dirname(folder)
  }
}
// Mermaid's distribution already bundles several dependencies into its
// chunks. Collect their published notices from the source installation too.
for (const folder of packages) {
  const { dependencies = {} } = require(path.join(folder, 'package.json'))
  for (const name of Object.keys(dependencies)) {
    if (name === 'katex' || name.startsWith('@types/')) continue
    let parent = realpathSync(folder)
    while (parent !== path.dirname(parent)) {
      const candidate = path.join(parent, 'node_modules', name)
      if (existsSync(path.join(candidate, 'package.json'))) {
        packages.add(realpathSync(candidate))
        break
      }
      parent = path.dirname(parent)
    }
  }
}
const notices = [...packages].map(folder => {
  const { name, version, license } = require(path.join(folder, 'package.json'))
  const files = readdirSync(folder).filter(file => /^(?:licen[cs]e|notice|copying)(?:[._-].*)?$/i.test(file))
  const contents = files.map(file => readFileSync(path.join(folder, file), 'utf8').trim()).join('\n\n')
  return `${name} ${version} (${license ?? 'see notice'})\n${contents}`
}).sort().join('\n\n------------------------------------------------------------\n\n')
writeFileSync(path.join(root, 'public/licenses/folio-diagrams.txt'), notices.replace(/[ \t]+$/gm, '') + '\n')
