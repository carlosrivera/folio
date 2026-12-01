// Regenerate Folio's checked-in grammar from a Highlight.js 11.12.0 extraction.
const { copyFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
if (!process.argv[2]) throw new Error('Pass the path to Highlight.js 11.12.0')
const source = path.resolve(process.argv[2])
if (require(path.join(source, 'package.json')).version !== '11.12.0') throw new Error('Expected Highlight.js 11.12.0')
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve(path.join(root, 'node_modules/vite/package.json'))] }))

const extra = [
  'clojure', 'cmake', 'dart', 'dockerfile', 'elixir', 'elm', 'erlang', 'haskell',
  'julia', 'latex', 'matlab', 'nginx', 'nim', 'nix', 'ocaml', 'powershell',
  'protobuf', 'scala', 'scheme', 'apache', 'vim', 'groovy',
  'c', 'cpp', 'css', 'go', 'xml', 'java', 'javascript', 'django',
  'json', 'less', 'markdown', 'php', 'pgsql', 'python', 'rust', 'scss',
  'sql', 'typescript', 'yaml', 'brainfuck', 'csharp', 'coffeescript', 'lisp', 'crystal',
  'd', 'diff', 'ebnf', 'fortran', 'fsharp', 'gherkin', 'haxe', 'http',
  'kotlin', 'livescript', 'lua', 'mathematica', 'nsis', 'objectivec', 'delphi', 'perl',
  'ini', 'properties', 'puppet', 'q', 'r', 'ruby', 'sas', 'shell',
  'bash', 'smalltalk', 'sml', 'excel', 'stylus', 'swift', 'tcl', 'vbscript',
  'verilog', 'vhdl', 'xquery',
]
const aliases = {
  "ecmascript": "javascript",
  "node": "javascript",
  "wsdl": "xml",
  "coffee-script": "coffeescript",
  "objective-c": "objectivec",
  "objc++": "objectivec",
  "rscript": "r",
  "jruby": "ruby",
  "macruby": "ruby",
  "rake": "ruby",
  "rbx": "ruby",
  "spreadsheet": "excel",
  "formula": "excel"
}
const imports = extra.map((name, index) => `import language${index} from './es/languages/${name}.js';`).join('\n')
const registers = extra.map((name, index) => `if (!engine.listLanguages().includes('${name}')) engine.registerLanguage('${name}', language${index});`).join('\n')
const result = esbuild.buildSync({
  stdin: {
    contents: `import engine from './es/common.js';\n${imports}\n${registers}\nfor (const [alias, languageName] of Object.entries(${JSON.stringify(aliases)})) engine.registerAliases(alias, { languageName });\nexport default engine;`,
    resolveDir: source,
  },
  outfile: path.join(root, 'src/lib/code/grammars.js'),
  absWorkingDir: source,
  format: 'esm',
  bundle: true,
  target: 'es2022',
  write: false,
  banner: { js: '// Adapted from Highlight.js 11.12.0. See public/licenses/folio-code.txt.' },
})
for (const file of result.outputFiles) writeFileSync(file.path, file.text.replace(/^ +$/gm, ''))
copyFileSync(path.join(source, 'LICENSE'), path.join(root, 'public/licenses/folio-code.txt'))
