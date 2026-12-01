// Regenerate Folio's Markdown compatibility grammar from the pinned sources.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve(path.join(root, 'node_modules/vite/package.json'))] }))
const { metafile } = esbuild.buildSync({
  stdin: {
    contents: `export { default as MarkdownIt } from 'markdown-it';
      export { default as footnotes } from 'markdown-it-footnote';
      export { tex } from '@mdit/plugin-tex';`,
    resolveDir: root,
  },
  absWorkingDir: root,
  outfile: 'src/lib/markdown/grammar.js',
  format: 'esm',
  bundle: true,
  target: 'es2022',
  metafile: true,
  banner: { js: '// Markdown, footnote, and TeX delimiter grammars. See public/licenses/folio-markdown.txt.' },
})
const packages = new Set()
for (const file of Object.keys(metafile.inputs)) {
  let folder = path.dirname(path.resolve(root, file))
  while (folder !== path.dirname(folder)) {
    if (fs.existsSync(path.join(folder, 'package.json'))) {
      const manifest = require(path.join(folder, 'package.json'))
      if (manifest.name) {
        packages.add(folder)
        break
      }
    }
    folder = path.dirname(folder)
  }
}
const notices = [...packages].map(folder => {
  const { name, version } = require(path.join(folder, 'package.json'))
  const licenses = fs.readdirSync(folder).filter(file => /^licen[sc]e(?:[._-].*)?$/i.test(file))
  return `${name} ${version}\n${licenses.map(file => fs.readFileSync(path.join(folder, file), 'utf8').trim()).join('\n')}`
}).sort()
fs.writeFileSync(path.join(root, 'public/licenses/folio-markdown.txt'), notices.join('\n\n').replace(/[ \t]+$/gm, '') + '\n')
