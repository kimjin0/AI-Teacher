import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import type { Plugin } from 'vite'

/** 시험용 빌드(VITE_EMULATOR=1)에서만 로컬 Firebase 에뮬레이터 접속을 허용한다. */
function emulatorCsp(): Plugin {
  return {
    name: 'emulator-csp',
    transformIndexHtml(html) {
      if (process.env['VITE_EMULATOR'] !== '1') return html
      return html.replace('https://*.googleapis.com;', 'https://*.googleapis.com http://127.0.0.1:9099 http://127.0.0.1:8080;')
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [vue(), emulatorCsp()]
  }
})
