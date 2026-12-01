// Regenerate the checked-in YAML 1.2 grammar from a YAML 2.9.1 extraction.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
if (!process.argv[2]) throw new Error('Pass the path to YAML 2.9.1')
const source = path.resolve(process.argv[2])
if (require(path.join(source, 'package.json')).version !== '2.9.1') throw new Error('Expected YAML 2.9.1')
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve(path.join(root, 'node_modules/vite/package.json'))] }))
esbuild.buildSync({
  stdin: { contents: "export { parse, parseDocument, stringify, isMap } from './browser/index.js';", resolveDir: source },
  absWorkingDir: source,
  outfile: path.join(root, 'src/lib/yaml/grammar.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  banner: { js: '// YAML grammar adapted from YAML 2.9.1. See public/licenses/folio-yaml.txt.' },
})
fs.copyFileSync(path.join(source, 'LICENSE'), path.join(root, 'public/licenses/folio-yaml.txt'))
