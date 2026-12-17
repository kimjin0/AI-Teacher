// 렌더러에 내줄 함수 목록. ipcRenderer를 통째로 넘기지 않는다.
import { contextBridge, ipcRenderer } from 'electron'
import type { Api, Collection } from './api'

const call = <T>(channel: string, arg?: unknown): Promise<T> => ipcRenderer.invoke(channel, arg) as Promise<T>

const api: Api = {
  store: {
    list: (name: Collection) => call('store:list', name)
  },
  ai: {
    status: () => call('ai:status'),
    setKey: (key) => call('ai:setKey', key),
    clearKey: () => call('ai:clearKey'),
    setModel: (model) => call('ai:setModel', model),
    usage: () => call('ai:usage'),
    grade: (input) => call('ai:grade', input),
    generate: (input) => call('ai:generate', input),
    contrast: (input) => call('ai:contrast', input),
    review: (input) => call('ai:review', input),
    drill: (input) => call('ai:drill', input)
  }
}

contextBridge.exposeInMainWorld('api', api)
