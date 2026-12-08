import type { SignInAttemptId } from '@deepseek-ai/dsh-deepseek-account/types'
/** Native welcome window and its presentation-only renderer. */

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, ipcMain, net, shell, type BrowserWindowConstructorOptions, type IpcMainInvokeEvent } from 'electron'
import type { DesktopLocale } from './locale.ts'
import { requestExpertKey, type ExpertAccess } from './expert-gate.ts'
import type { ExpertApm } from './expert-apm.ts'
import { expertMessages } from './expert-locale.ts'
import { EXPERT_DESKTOP_NAME, EXPERT_PROJECTS_URL, WELCOME_IPC, type ExpertGateIssue, type WelcomeOperations } from './welcome-api.ts'

/**
 * Resolve the fixed-size welcome window's native material and controls.
 * @param platform - operating system hosting Electron.
 * @param locale - shell-owned localized copy.
 * @returns sandboxed window options with a locale-only preload.
 */
export function welcomeWindowOptions(platform: NodeJS.Platform, locale: DesktopLocale): BrowserWindowConstructorOptions {
  return {
    width: 600,
    height: 700,
    useContentSize: true,
    center: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: locale.messages.welcomeTitle,
    backgroundColor: platform === 'darwin' || platform === 'win32' ? '#00000000' : '#FFFFFF',
    ...(platform === 'darwin' ? {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 21, y: 21 },
      vibrancy: 'menu',
      visualEffectState: 'active',
    } as const : {}),
    ...(platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#00000000', symbolColor: '#0F1115', height: 42 },
      backgroundMaterial: 'acrylic',
    } as const : {}),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload-welcome.cjs', import.meta.url)),
      additionalArguments: [`--dsh-welcome-locale=${locale.id}`],
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  }
}

let disposeActiveHandlers: (() => void) | undefined

/**
 * Open the process's sole welcome window with desktop-owned operations.
 * Replaces IPC ownership immediately; the caller closes the previous native window.
 * @param locale - shell-owned localized copy.
 * @param operations - credential write and this-launch-only skip actions.
 * @returns the visible window; a failed load destroys it before rejecting.
 */
export async function openWelcomeWindow(locale: DesktopLocale, operations: Omit<WelcomeOperations, 'confirmExpert'> & {
  expertCloudOrigin?: string | undefined
  expertDeviceToken?: string | undefined
  apm?: ExpertApm | undefined
  expertProductName?: string | undefined
  expertEnvironment?: 'test' | 'production' | undefined
  confirmExpert?: (access: ExpertAccess) => Promise<void>
}): Promise<BrowserWindow> {
  const options = welcomeWindowOptions(process.platform, locale)
  const confirmExpert = operations.confirmExpert
  if (confirmExpert !== undefined) {
    options.width = 500
    options.height = 406
    options.backgroundColor = '#ffffff'
    delete options.vibrancy
    options.title = operations.expertProductName ?? EXPERT_DESKTOP_NAME
    options.webPreferences?.additionalArguments?.push('--dsh-expert-desktop')
  }
  const window = new BrowserWindow(options)
  if (operations.expertProductName) window.on('page-title-updated', event => event.preventDefault())
  disposeActiveHandlers?.()
  let active = true
  const disposeHandlers = (): void => {
    if (!active) return
    active = false
    for (const channel of [
      WELCOME_IPC.analyticsEnabled, WELCOME_IPC.analytics, WELCOME_IPC.takeNotice, WELCOME_IPC.saveApiKey,
      WELCOME_IPC.skip, WELCOME_IPC.start, WELCOME_IPC.cancel, WELCOME_IPC.copyLink, WELCOME_IPC.expertConfirm,
    ]) {
      ipcMain.removeHandler(channel)
    }
    disposeActiveHandlers = undefined
  }
  disposeActiveHandlers = disposeHandlers
  const assertSender = (event: IpcMainInvokeEvent): void => {
    if (!active || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('desktop welcome: rejected action from an unowned frame')
    }
  }
  let submissions = 0
  if (confirmExpert !== undefined) ipcMain.handle(WELCOME_IPC.expertConfirm, async (event, uuid: unknown, talentId: unknown) => {
    assertSender(event)
    const apm = operations.apm
    apm?.identify(talentId)
    const attempt = ++submissions
    const startedAt = performance.now()
    const phase = attempt === 1 ? 'first' : 'retry'
    apm?.event('expert_entry_submit', { phase })
    let issue: ExpertGateIssue | null = 'workspace'
    try {
      const trace = (message: string): void => {
        if (operations.expertEnvironment === 'test' && active && !window.isDestroyed()) {
          window.webContents.send(WELCOME_IPC.expertRequest, message)
        }
      }
      const admission = await requestExpertKey(uuid, talentId, operations.expertCloudOrigin,
        async (url, options) => {
          const target = url instanceof URL ? url.href : String(url)
          const label = `POST ${target}`
          const started = performance.now()
          trace(label)
          try {
            const response = await net.fetch(target, options)
            if (!response.ok) apm?.event('expert_cloud_error', { route: 'claim-key', kind: 'http', status: String(response.status) })
            trace(`${label} → HTTP ${response.status} (${Math.round(performance.now() - started)} ms)`)
            return response
          } catch (error) {
            apm?.event('expert_cloud_error', { route: 'claim-key', kind: 'network' })
            trace(`${label} → 未收到 HTTP 响应 (${Math.round(performance.now() - started)} ms)`)
            throw error
          }
        }, operations.expertDeviceToken)
      if ('issue' in admission) {
        issue = admission.issue
        if (admission.businessFailure) apm?.event('expert_cloud_error', { route: 'claim-key', kind: 'business', code: issue })
        return issue
      }
      assertSender(event)
      await confirmExpert(admission.access)
      issue = null
      return null
    } finally {
      apm?.event('expert_entry_result', { phase, result: issue ? 'failure' : 'success',
        ...(issue ? { code: issue, message: expertMessages.issues[issue] } : {}),
      }, { duration_ms: Math.round(performance.now() - startedAt) })
    }
  })
  ipcMain.handle(WELCOME_IPC.analyticsEnabled, (event) => {
    assertSender(event)
    return operations.analyticsEnabled()
  })
  ipcMain.handle(WELCOME_IPC.analytics, async (event, eventName: unknown, attributes: unknown) => {
    assertSender(event)
    if (typeof attributes !== 'object' || attributes === null || Array.isArray(attributes)) throw new Error('desktop welcome: invalid analytics attributes')
    if (eventName === 'auth_page_click' && 'button_name' in attributes && Object.keys(attributes).length === 1
      && (attributes.button_name === 'sign_in' || attributes.button_name === 'api-key')) {
      await operations.analytics?.(eventName, { button_name: attributes.button_name })
    } else if ((eventName === 'auth_page_view' || eventName === 'api_key_save_click') && Object.keys(attributes).length === 0) {
      await operations.analytics?.(eventName, {})
    } else throw new Error('desktop welcome: invalid analytics event')
  })
  ipcMain.handle(WELCOME_IPC.takeNotice, async (event) => { assertSender(event); return operations.takeNotice() })
  ipcMain.handle(WELCOME_IPC.saveApiKey, async (event, value: unknown) => {
    assertSender(event)
    if (typeof value !== 'string' || !/^[\x21-\x7e]+$/.test(value)) return { ok: false }
    return operations.saveApiKey(value)
  })
  ipcMain.handle(WELCOME_IPC.skip, async (event) => {
    assertSender(event)
    await operations.skip()
  })
  ipcMain.handle(WELCOME_IPC.start, async (event) => { assertSender(event); return operations.startSignIn() })
  ipcMain.handle(WELCOME_IPC.cancel, async (event, id: unknown) => {
    assertSender(event)
    if (typeof id !== 'string') throw new Error('desktop welcome: invalid attempt')
    return operations.cancelSignIn(id as SignInAttemptId)
  })
  ipcMain.handle(WELCOME_IPC.copyLink, async (event, id: unknown) => {
    assertSender(event)
    if (typeof id !== 'string') throw new Error('desktop welcome: invalid attempt')
    return operations.copySignInLink(id as SignInAttemptId)
  })
  window.once('closed', disposeHandlers)
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (active && confirmExpert !== undefined && url === EXPERT_PROJECTS_URL) {
      void shell.openExternal(EXPERT_PROJECTS_URL).catch((error: unknown) => { console.error('Could not open the expert projects page', error) })
    }
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => { event.preventDefault() })
  try {
    const file = join(app.getAppPath(), 'renderer', 'welcome.html')
    if (operations.expertEnvironment === 'test') await window.loadFile(file, { query: { environment: 'test' } })
    else await window.loadFile(file)
  } catch (error) {
    disposeHandlers()
    if (!window.isDestroyed()) window.destroy()
    throw error
  }
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Another window can replace ownership during loadFile.
  if (active && !window.isDestroyed()) {
    window.show()
    operations.apm?.pageview('welcome')
    void operations.analytics?.('auth_page_view', {})
  }
  return window
}
