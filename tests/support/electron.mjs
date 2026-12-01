import host from './headless.cjs'

export const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, shell } = host
export default host
