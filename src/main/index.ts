import { app, BrowserWindow, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { FileStore, isCollection } from './file-store'

const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']

function createWindow(): void {
  const win = new BrowserWindow({
    width: 980,
    height: 780,
    minWidth: 720,
    minHeight: 560,
    show: false,
    title: 'AI-Teacher',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => win.show())

  // 새 창을 열지 않고, 앱 화면 밖의 주소로 이동하지 않는다.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
  })

  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

void app.whenReady().then(() => {
  // 화면이 요청하는 권한(마이크, 알림 등)은 쓰지 않으므로 모두 거절한다.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

  const store = new FileStore(join(app.getPath('userData'), 'data'))

  ipcMain.handle('store:list', (_event, name: unknown) => {
    if (!isCollection(name)) throw new Error('알 수 없는 저장 대상')
    return store.list(name)
  })
  ipcMain.handle('store:append', (_event, name: unknown, doc: unknown) => {
    if (!isCollection(name)) throw new Error('알 수 없는 저장 대상')
    return store.append(name, doc)
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
