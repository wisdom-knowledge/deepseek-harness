/** Capture uncaught exceptions in the application's main JavaScript world. */
import { contextBridge, ipcRenderer } from 'electron'

declare global {
  interface Window {
    dshReportExpertError(name: string, message: string, stack?: string): void
  }
}

/** Install before the expert page executes its scripts. */
export function observeExpertRendererErrors(): void {
  contextBridge.exposeInMainWorld('dshReportExpertError', (name: string, message: string, stack?: string) => {
    if (typeof name === 'string' && typeof message === 'string') {
      ipcRenderer.send('dsh:expert-js-error', name.slice(0, 80), message.slice(0, 1000), typeof stack === 'string' ? stack.slice(0, 4000) : '')
    }
  })
  contextBridge.executeInMainWorld({ func: () => {
    const report = window.dshReportExpertError
    window.addEventListener('error', e => report(e.error instanceof Error ? e.error.name : 'Error', e.message, e.error?.stack))
    window.addEventListener('unhandledrejection', (e) => {
      const error = e.reason
      report('UnhandledRejection', error instanceof Error ? error.message : typeof error === 'string' ? error : 'Promise rejected', error instanceof Error ? error.stack : undefined)
    })
  } })
}
