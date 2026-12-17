// What the renderer may ask for. Wiring only: call an operation, publish, and
// answer — the deciding is `operations.ts`'s.
//
// Every handler is registered in one call from `index.ts`, at whenReady.

import path from 'node:path'
import { app, dialog, ipcMain, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type {
  AttachmentsTarget,
  BootstrapPayload,
  CancelResult,
  CancelTarget,
  DataTarget,
  OpenAttachmentsResult,
  OpenDataResult,
  OpenFolderResult,
  ReplaceTarget,
  ReportResult,
  ReportTarget,
  StartResult,
  DeleteTarget,
  DeleteResult,
  LockReportResult,
  LockReportTarget,
  MailAccount,
  MailRecipients,
  MailResult,
  MailSettings,
  MailSettingsResult,
  MailSwitchTarget,
  RerunReportResult,
  RerunReportTarget,
  SaveReportResult,
  SaveReportTarget,
  SendMailTarget,
  VisualizeResult,
  VisualizeTarget
} from '@shared/protocol'
import { throw_cocoa } from '@shared/error'
import { empty_world } from '@shared/world'
import { boot } from '../boot'
import { mail_settings } from '../mail/app_mail'
import * as operations from './operations'
import { display_path } from '../engine/world'
import { bring_forward, open_directory, workspace_at } from '../shell/windows'
import type { Workspace } from '../workspace/workspace'

/** The asking window's workspace. A window without one has nothing to ask about. */
function workspace_of(event: IpcMainInvokeEvent): Workspace {
  return workspace_at(event.sender) ?? throw_cocoa('no folder is open in this window')
}

/**
 * Define message between main process and render process
 */
export function register_ipc(): void {
  // The renderer pulls its starting world; a reload is its own resync. Events
  // sent before the bootstrap answer are applied to the old page state and then
  // overwritten by the (newer) bootstrap — order-safe either way.
  ipcMain.handle('cocoa:bootstrap', async (event): Promise<BootstrapPayload> => {
    // A development control (§28): the Starting state is sub-second and
    // cannot be seen, let alone driven, unless the answer is held.
    if (boot.bootstrap_delay_ms > 0) {
      await new Promise((resolve) => setTimeout(resolve, boot.bootstrap_delay_ms))
    }
    const workspace = workspace_at(event.sender)
    return workspace === null
      ? { directory: null, world: empty_world() }
      : { directory: display_path(workspace.root), world: workspace.publisher.current_world() }
  })

  // Events go out before the answer (publish-before-emit): by the time the
  // renderer learns the run id, it has already applied the run.
  ipcMain.handle(
    'cocoa:start',
    async (
      event,
      name: string,
      parameters: Record<string, unknown>,
      target_cluster: string | null,
      replaces?: ReplaceTarget,
      mail?: boolean
    ): Promise<StartResult> => {
      const { engine, publisher } = workspace_of(event)
      const result = await operations.start_run(
        engine,
        name,
        parameters,
        target_cluster,
        'human',
        replaces,
        mail === true
      )
      publisher.publish_cycle()
      return result
    }
  )

  // A cancel that was accepted has already moved the run to `CANCELLING`, and
  // the modal closes on the answer — so the events must precede it here too, or
  // the page behind the modal would still read `RUNNING`.
  ipcMain.handle('cocoa:cancel', async (event, target: CancelTarget): Promise<CancelResult> => {
    const { engine, publisher } = workspace_of(event)
    const result = await operations.cancel(engine, target)
    publisher.publish_cycle()
    return result
  })

  // Deletion is synchronous — files and memory — and the events go out
  // before the modal closes, so the page behind it never shows the run it
  // just deleted.
  ipcMain.handle('cocoa:delete_run', (event, target: DeleteTarget): DeleteResult => {
    const { engine, publisher } = workspace_of(event)
    const result = operations.delete_run(engine, target)
    publisher.publish_cycle()
    return result
  })

  // A re-run marks the report due and answers; the run reads `Generating`
  // before the button's answer arrives. A tick is asked for at once rather
  // than in up to three seconds — dropped if one is already under way, which
  // takes the report itself or leaves it to the next.
  ipcMain.handle('cocoa:rerun_report', (event, target: RerunReportTarget): RerunReportResult => {
    const { engine, publisher, refresher } = workspace_of(event)
    const result = operations.rerun_report(engine, target)
    publisher.publish_cycle()
    if (result.ok) {
      void refresher.refresh()
    }
    return result
  })

  // A lock is a field on the record: written, published, answered.
  ipcMain.handle('cocoa:lock_report', (event, target: LockReportTarget): LockReportResult => {
    const { engine, publisher } = workspace_of(event)
    const result = operations.lock_report(engine, target)
    publisher.publish_cycle()
    return result
  })

  // Nothing stands between the click and the picker, and a path is never typed
  // by hand (§11.5). A window without a workspace takes the directory itself,
  // and its page loads again.
  ipcMain.handle('cocoa:open_folder', async (): Promise<OpenFolderResult> => {
    const picked = await dialog.showOpenDialog({
      title: 'Open folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (picked.canceled || picked.filePaths.length === 0) {
      return { ok: false, cancelled: true, message: '' }
    }
    const outcome = open_directory(picked.filePaths[0])
    if (!outcome.ok) {
      return { ok: false, cancelled: false, message: outcome.message }
    }
    bring_forward(outcome.workspace)
    return { ok: true }
  })

  // Reading a report neither changes engine state nor runs a script: one
  // synchronous look at the disk.
  ipcMain.handle('cocoa:report', (event, target: ReportTarget): ReportResult =>
    operations.read_report(workspace_of(event).engine, target)
  )

  // Attachments are whatever a report script brought, of any kind and size, so
  // they are the file manager's to show, not the app's.
  ipcMain.handle(
    'cocoa:open_attachments',
    async (event, target: AttachmentsTarget): Promise<OpenAttachmentsResult> => {
      const location = operations.attachments_location(workspace_of(event).engine, target)
      if (!location.ok) {
        return location
      }
      const error = await shell.openPath(location.dir)
      return error === '' ? { ok: true } : { ok: false, message: error }
    }
  )

  // The data are the file manager's to show too, where they lie: nothing is
  // copied to be looked at.
  ipcMain.handle('cocoa:open_data', async (event, target: DataTarget): Promise<OpenDataResult> => {
    const location = operations.data_location(workspace_of(event).engine, target)
    if (!location.ok) {
      return location
    }
    const error = await shell.openPath(location.dir)
    return error === '' ? { ok: true } : { ok: false, message: error }
  })

  // The person names the copy, a name suggested in their home; nothing is
  // written until they have said so.
  ipcMain.handle(
    'cocoa:save_report',
    async (event, target: SaveReportTarget): Promise<SaveReportResult> => {
      const { engine, publisher } = workspace_of(event)
      const name =
        publisher.current_world().entities.find((entity) => entity.id === target.entity_id)?.name ??
        path.basename(target.entity_id)
      const picked = await dialog.showSaveDialog({
        title: 'Save report as',
        defaultPath: path.join(app.getPath('home'), `${name}-run-${target.run_id}-report`),
        buttonLabel: 'Save'
      })
      if (picked.canceled || picked.filePath === undefined || picked.filePath === '') {
        return { ok: false, cancelled: true, message: '' }
      }
      return operations.save_report(engine, target, picked.filePath)
    }
  )

  // A viewer is the person's to close, so the answer is "started". One that
  // exits non-zero — at once, or an hour later — is said as a notice of its own.
  ipcMain.handle('cocoa:visualize', (event, target: VisualizeTarget): Promise<VisualizeResult> => {
    const { engine, send } = workspace_of(event)
    return operations.visualize(engine, target, (error) =>
      send([{ kind: 'notice', level: 'error', text: error.message }])
    )
  })

  // A switch is a field on the record: written, published, answered.
  ipcMain.handle('cocoa:set_mail', (event, target: MailSwitchTarget): MailResult => {
    const { engine, publisher } = workspace_of(event)
    const result = operations.set_mail(engine, target)
    publisher.publish_cycle()
    return result
  })

  // Published twice: the page reads `Sending` while the script and the send
  // run, and the outcome once they are done.
  ipcMain.handle('cocoa:send_mail', async (event, target: SendMailTarget): Promise<MailResult> => {
    const { engine, publisher } = workspace_of(event)
    const sending = operations.send_mail(engine, target)
    publisher.publish_cycle()
    const result = await sending
    publisher.publish_cycle()
    return result
  })

  // Mail settings are the profile's, not a workspace's: any window may ask.
  ipcMain.handle('cocoa:mail_settings', (): MailSettings => mail_settings.view())

  ipcMain.handle('cocoa:set_mail_account', (_event, account: MailAccount): MailSettingsResult => {
    try {
      mail_settings.set_account(account.key, account.from)
      return { ok: true, settings: mail_settings.view() }
    } catch (error) {
      return { ok: false, message: (error as Error).message }
    }
  })

  ipcMain.handle(
    'cocoa:set_mail_recipients',
    (_event, recipients: MailRecipients): MailSettingsResult => {
      try {
        mail_settings.set_recipients(recipients.entity_id, recipients.text)
        return { ok: true, settings: mail_settings.view() }
      } catch (error) {
        return { ok: false, message: (error as Error).message }
      }
    }
  )

  // The status bar's refresh: it waits out a tick already under way and says
  // how it went. One at a time — a second while it is pending is ignored,
  // which the held-down button makes a stray rather than a case.
  ipcMain.handle('cocoa:refresh', async (event): Promise<void> => {
    await workspace_of(event).refresher.refresh(true)
  })
}
