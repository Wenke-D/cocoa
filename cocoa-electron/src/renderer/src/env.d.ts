/// <reference types="svelte" />
/// <reference types="vite/client" />

import type { Params } from '@shared/params'
import type {
  AttachmentsTarget,
  BootstrapPayload,
  CancelResult,
  CancelTarget,
  CocoaEvent,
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

declare global {
  interface Window {
    cocoa: {
      bootstrap(): Promise<BootstrapPayload>
      start_run(
        name: string,
        parameters: Params,
        target_cluster: string | null,
        replaces?: ReplaceTarget,
        mail?: boolean
      ): Promise<StartResult>
      cancel(target: CancelTarget): Promise<CancelResult>
      delete_run(target: DeleteTarget): Promise<DeleteResult>
      report(target: ReportTarget): Promise<ReportResult>
      rerun_report(target: RerunReportTarget): Promise<RerunReportResult>
      lock_report(target: LockReportTarget): Promise<LockReportResult>
      save_report(target: SaveReportTarget): Promise<SaveReportResult>
      open_attachments(target: AttachmentsTarget): Promise<OpenAttachmentsResult>
      open_data(target: DataTarget): Promise<OpenDataResult>
      visualize(target: VisualizeTarget): Promise<VisualizeResult>
      set_mail(target: MailSwitchTarget): Promise<MailResult>
      send_mail(target: SendMailTarget): Promise<MailResult>
      mail_settings(): Promise<MailSettings>
      set_mail_account(account: MailAccount): Promise<MailSettingsResult>
      set_mail_recipients(recipients: MailRecipients): Promise<MailSettingsResult>
      open_folder(): Promise<OpenFolderResult>
      refresh_now(): Promise<void>
      on_events(callback: (events: CocoaEvent[]) => void): () => void
    }
  }
}

export {}
