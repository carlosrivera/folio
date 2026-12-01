const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const root = path.resolve(__dirname, '..')
const ts = require(path.join(root, 'node_modules/typescript'))
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve(path.join(root, 'node_modules/vite/package.json'))] }))
// Pass a checkout or npm extraction of the exact upstream version. The
// application build uses the checked-in port and never runs this script.
const upstream = process.argv[2]
if (!upstream) throw new Error('Usage: node scripts/port-tex-grammar.cjs /path/to/katex-0.16.47')
const packageDir = path.resolve(upstream)
if (require(path.join(packageDir, 'package.json')).version !== '0.16.47') {
  throw new Error('The TeX port targets KaTeX 0.16.47')
}
const source = path.join(packageDir, 'src')
const port = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-tex-'))
fs.cpSync(source, port, { recursive: true })
const output = path.join(root, 'src/lib/math')

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(file)
      continue
    }
    if (!file.endsWith('.ts') || file.endsWith('.d.ts')) continue
    const content = fs.readFileSync(file, 'utf8')
    const ast = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true)
    const removals = []
    function visit(node) {
      if (
        ((ts.isMethodDeclaration(node) || ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isBindingElement(node)) && node.name?.getText(ast) === 'htmlBuilder') ||
        (ts.isIfStatement(node) && node.expression.getText(ast) === 'htmlBuilder')
      ) {
        let end = node.end
        const comma = /^\s*,/.exec(content.slice(end))
        if (comma) end += comma[0].length
        removals.push([node.getStart(ast), end])
        return
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
    let modified = content
    for (const [start, end] of removals.reverse()) modified = modified.slice(0, start) + modified.slice(end)
    fs.writeFileSync(file, modified)
  }
}
walk(port)

function edit(name, transform) {
  const file = path.join(port, name)
  fs.writeFileSync(file, transform(fs.readFileSync(file, 'utf8')))
}

edit('buildMathML.ts', content => content
  .replace('import {fontMap, makeSpan} from "./buildCommon";\n', '')
  .replace('import {getCharacterMetrics} from "./fontMetrics";\n', '')
  .replace('import type {DomSpan, HtmlDomNode} from "./domTree";\n', '')
  .replace('const noVariantSymbols = new Set(["\\\\imath", "\\\\jmath"]);\n', '')
  .replace('    mathit: "italic",', '    mathit: "italic",\n    mathrm: "normal",')
  .replace(/    const mode = group\.mode;\n([\s\S]+?)(    let text = group\.text;[\s\S]+?    return null;\n};)/,
    (_, keep) => keep + '    return null;\n};')
  .replace('    forMathmlOnly: boolean,\n): DomSpan {', '): MathNode {')
  .replace(/    \/\/ You can't style <math> nodes,[\s\S]+?\n}/, '    return math;\n}'))

// The upstream accessibility-only tree left the tag cells empty. The same
// cells now draw the equation numbers, so populate them from the parsed row.
edit('environments/array.ts', content => content
  .replace('import {MathNode}', 'import {MathNode, TextNode}')
  .replace('    const tag = new MathNode("mtd", [], ["mml-eqn-num"]);', '    let equationNumber = 0;')
  .replace('        if (group.tags && group.tags[i]) {', `        const rowTag = group.tags?.[i];
        if (rowTag) {
            const tagContent = rowTag === true
                ? new MathNode("mtext", [new TextNode(\`(\${++equationNumber})\`)])
                : mml.buildExpressionRow(rowTag, options);
            const tag = new MathNode("mtd", [tagContent], ["mml-eqn-num"]);`)
  // The outer rules were transposed in the legacy accessibility tree.
  .replace('menclose += "top ";', 'menclose += "left ";')
  .replace('menclose += "bottom ";', 'menclose += "right ";')
  .replace('hlines[0].length > 0 ? "left "', 'hlines[0].length > 0 ? "top "')
  .replace('hlines[hlines.length - 1].length > 0 ? "right "', 'hlines[hlines.length - 1].length > 0 ? "bottom "'))

edit('macros.ts', content => content
  .replace('import fontMetricsData from "./fontMetricsData";\n', '')
  .replace(/const latexRaiseA = makeEm\(fontMetricsData[^;]+;/, 'const latexRaiseA = "0.2155em";'))

fs.writeFileSync(path.join(port, 'folio.ts'), `
import "./functions";
import "./environments";
import Settings from "./Settings";
import Options from "./Options";
import Style from "./Style";
import parseTree from "./parseTree";
import buildMathML from "./buildMathML";
export {default as ParseError} from "./ParseError";
export {MathNode, TextNode} from "./mathMLTree";

export function compileTex(source: string, displayMode: boolean, throwOnError: boolean, macros: import("./defineMacro").MacroMap) {
    const settings = new Settings({
        displayMode,
        throwOnError,
        trust: false,
        macros,
        strict: "ignore",
        maxExpand: 1000,
        maxSize: 100,
    });
    const options = new Options({
        style: displayMode ? Style.DISPLAY : Style.TEXT,
        maxSize: settings.maxSize,
        minRuleThickness: settings.minRuleThickness,
    });
    return buildMathML(parseTree(source, settings), source, options, displayMode);
}
`)
fs.mkdirSync(output, { recursive: true })
esbuild.buildSync({
  absWorkingDir: port,
  entryPoints: ['folio.ts'],
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  treeShaking: true,
  outfile: path.join(output, 'tex-grammar.js'),
  banner: { js: '// TeX syntax and MathML compilation adapted from KaTeX 0.16.47 (MIT).\n// See public/licenses/folio-tex.txt at the repository root.' },
  write: false,
}).outputFiles.forEach(file => {
  // The generated module paths are relative to the upstream source directory.
  fs.writeFileSync(file.path, file.text)
})
fs.copyFileSync(path.join(packageDir, 'LICENSE'), path.join(root, 'public/licenses/folio-tex.txt'))
fs.rmSync(port, { recursive: true, force: true })
