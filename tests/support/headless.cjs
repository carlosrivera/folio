// Run the existing window-based suites against the real renderer and preload.
// Only Electron's host APIs are simulated. Chromium still handles layout,
// keyboard input, printing and screenshots.
const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { registerHooks } = require('node:module')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')
const { version } = require('../../package.json')

const root = path.resolve(__dirname, '../..')
const windows = new Set()
const handlers = new Map()
const ipcMain = new EventEmitter()
let browser
let focusedWindow
let exitPending = false
let nextWindowId = 0
const appPaths = new Map()
if (process.env.FOLIO_TEST_USER_DATA) appPaths.set('userData', process.env.FOLIO_TEST_USER_DATA)
const app = Object.assign(new EventEmitter(), {
  isPackaged: false,
  getAppPath: () => root,
  getVersion: () => version,
  setName(name) { this.name = name },
  setPath(name, value) { appPaths.set(name, value) },
  getPath(name) {
    if (!appPaths.has(name)) throw new Error(`No test path registered for ${name}`)
    return appPaths.get(name)
  },
  setAboutPanelOptions() {},
  addRecentDocument() {},
  clearRecentDocuments() {},
  whenReady: () => Promise.resolve(),
  exit(code = process.exitCode ?? 0) {
    if (exitPending) return
    exitPending = true
    for (const window of windows) window.destroy()
    const close = browser?.then(({ instance }) => instance.close())
    Promise.resolve(close).finally(() => process.exit(code))
  },
  quit() { this.exit() },
})

ipcMain.handle = (channel, handler) => {
  if (handlers.has(channel)) throw new Error(`Duplicate IPC handler: ${channel}`)
  handlers.set(channel, handler)
}
ipcMain.removeHandler = channel => handlers.delete(channel)

function preloadScript(preload) {
  const source = readFileSync(preload, 'utf8')
  return `(() => {
    const listeners = new Map()
    const ipcRenderer = {
      invoke: (name, ...args) => __folioHostIpc('invoke', name, args),
      send: (name, ...args) => { void __folioHostIpc('send', name, args) },
      on(name, callback) {
        if (!listeners.has(name)) listeners.set(name, new Set())
        listeners.get(name).add(callback)
      },
      removeListener(name, callback) { listeners.get(name)?.delete(callback) },
    }
    window.__folioRendererIpc = (name, args) => {
      for (const callback of listeners.get(name) ?? []) callback({}, ...args)
    }
    const contextBridge = { exposeInMainWorld(name, value) { window[name] = value } }
    const require = name => {
      if (name !== 'electron') throw new Error('Unexpected preload import: ' + name)
      return { contextBridge, ipcRenderer }
    }
    { ${source} }
  })()`
}

const keyboardModifiers = { shift: 'Shift', control: 'Control', alt: 'Alt', meta: 'Meta' }
const keyNames = { Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight' }

function startBrowser() {
  browser ??= chromium.launch({
    executablePath: process.env.FOLIO_TEST_CHROMIUM_EXECUTABLE || undefined,
    args: ['--allow-file-access-from-files'],
  }).then(async instance => ({
    instance,
    context: await instance.newContext({
      deviceScaleFactor: 1,
      colorScheme: 'light',
      locale: 'en-US',
    }),
  }))
  return browser
}

class WebContents extends EventEmitter {
  constructor(window) {
    super()
    this.window = window
    this.debugger = {
      attach() {},
      detach: async () => {
        if (this.debuggerSession) await (await this.debuggerSession).detach()
        this.debuggerSession = null
      },
      sendCommand: async (command, args) => {
        const page = await window.page
        if (command === 'Emulation.setEmulatedMedia') {
          await page.emulateMedia({ media: args.media })
          return undefined
        }
        this.debuggerSession ??= (await browser).context.newCDPSession(page)
        return (await this.debuggerSession).send(command, args)
      },
    }
    this.input = Promise.resolve()
    this.sent = Promise.resolve()
  }

  getURL() { return this.window.url }
  isLoading() { return this.window.loading }
  setWindowOpenHandler() {}

  send(channel, ...args) {
    // Preserve the order of main-to-renderer notifications even when several
    // messages are sent in one IPC handler.
    this.sent = this.sent.then(async () => {
      if (this.window.isDestroyed()) return
      const page = await this.window.page
      await page.evaluate(({ channel, args }) => {
        window.__folioRendererIpc?.(channel, args)
      }, { channel, args })
    }).catch(error => {
      if (!this.window.isDestroyed() && !this.window.isLoading()) throw error
    })
  }

  sendInputEvent({ type, keyCode, modifiers = [] }) {
    // The suites send both sequences and standalone key-down events. Each is
    // a discrete press in Chromium with the supplied modifier state.
    if (type !== 'keyDown') return
    const key = [...modifiers.map(modifier => keyboardModifiers[modifier]), keyNames[keyCode] ?? keyCode].join('+')
    this.input = this.input.then(async () => (await this.window.page).keyboard.press(key))
  }

  async executeJavaScript(code) {
    await this.window.navigation
    await this.input
    return (await this.window.page).evaluate(code)
  }

  reload() { return this.window.loadURL(this.window.url) }
  async insertCSS(content) { return (await this.window.page).addStyleTag({ content }) }
  async printToPDF({ printBackground, preferCSSPageSize, generateTaggedPDF }) {
    return (await this.window.page).pdf({ printBackground, preferCSSPageSize, tagged: generateTaggedPDF })
  }
  async capturePage() {
    const png = await (await this.window.page).screenshot()
    return { toPNG: () => png }
  }
}

class BrowserWindow extends EventEmitter {
  constructor(options = {}) {
    super()
    this.id = ++nextWindowId
    this.webContents = new WebContents(this)
    this.url = 'about:blank'
    this.loading = false
    this.destroyed = false
    windows.add(this)
    if (!focusedWindow || options.parent) focusedWindow = this
    this.page = (async () => {
      const { context } = await startBrowser()
      const page = await context.newPage()
      await page.setViewportSize({ width: options.width ?? 800, height: options.height ?? 600 })
      await page.exposeFunction('__folioHostIpc', (operation, channel, args) => {
        const event = { sender: this.webContents }
        if (operation === 'send') {
          ipcMain.emit(channel, event, ...args)
          return
        }
        const handler = handlers.get(channel)
        // Electron rejects missing handlers. The isolated editor suite mocks
        // only selected channels and already handles those rejections.
        if (!handler) throw new Error(`No IPC handler for ${channel}`)
        return handler(event, ...args)
      })
      if (options.webPreferences?.preload) {
        await page.addInitScript({ content: preloadScript(options.webPreferences.preload) })
      }
      page.on('pageerror', error => console.error('Browser error:', error))
      page.on('console', message => {
        const level = { warning: 2, error: 3 }[message.type()] ?? 0
        this.webContents.emit('console-message', {}, level, message.text(), message.location().lineNumber, message.location().url)
      })
      return page
    })()
  }

  static getAllWindows() { return [...windows] }
  static getFocusedWindow() { return focusedWindow ?? null }
  static fromWebContents(sender) { return sender.window }

  loadURL(url) {
    this.url = url
    this.loading = true
    this.navigation = this.page.then(page => page.goto(url, { waitUntil: 'load' })).then(() => {
      this.loading = false
      this.webContents.emit('did-finish-load')
      this.emit('ready-to-show')
    })
    return this.navigation
  }

  loadFile(file, { query } = {}) {
    const url = pathToFileURL(file)
    if (query) url.search = new URLSearchParams(query).toString()
    return this.loadURL(url.href)
  }

  isDestroyed() { return this.destroyed }
  show() {}
  focus() { focusedWindow = this }
  setDocumentEdited() {}
  setTitle() {}
  setRepresentedFilename() {}
  setSize(width, height) {
    const resize = this.page.then(page => page.setViewportSize({ width, height }))
    this.navigation = Promise.all([this.navigation, resize])
  }
  capturePage() { return this.webContents.capturePage() }

  close() {
    let canceled = false
    this.emit('close', { preventDefault() { canceled = true } })
    if (!canceled) this.destroy()
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    windows.delete(this)
    if (focusedWindow === this) focusedWindow = windows.values().next().value
    this.emit('closed')
    void this.page.then(page => page.close()).catch(() => {})
  }
}

const dialog = {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showSaveDialog: async () => ({ canceled: true }),
  showMessageBox: async () => ({ response: 0 }),
}
const Menu = { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }
const nativeTheme = { shouldUseDarkColors: false }
const nativeImage = { createFromPath: () => ({ isEmpty: () => true }) }
const shell = { openExternal: async () => {}, openPath: async () => '' }

module.exports = { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, nativeImage, shell }

// The production main bundle imports Electron as an ES module. Redirect it to
// this same test host. The preload uses its actual source via the bridge above.
const adapter = pathToFileURL(path.join(__dirname, 'electron.mjs')).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier === 'electron'
      ? { url: adapter, shortCircuit: true }
      : nextResolve(specifier, context)
  },
})
