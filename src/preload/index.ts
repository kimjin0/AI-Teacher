// 렌더러에 내줄 함수 목록. ipcRenderer를 통째로 넘기지 않는다.
import { contextBridge, ipcRenderer } from 'electron'
import type { Api, Collection } from './api'

const api: Api = {
  store: {
    list: (name: Collection) => ipcRenderer.invoke('store:list', name) as Promise<unknown[]>,
    append: (name: Collection, doc: unknown) => ipcRenderer.invoke('store:append', name, doc) as Promise<void>
  }
}

contextBridge.exposeInMainWorld('api', api)
