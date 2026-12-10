# 46. Settings Pages

What a person sets up once and seldom changes. Today that is mail
(convention §7.8): the account the mails are sent with, and who receives each
experiment's mails. Neither is stored in an experiment folder. cocoa keeps
both in `mail.json` in its per-user data, one file per profile.

## 46.1 Settings

Opened by the gear at the foot of the activity bar (§8.2). It is not about
any experiment, so no Explorer row is selected while it is shown.

One panel, `Mail`, with two fields and `Save`:

- `Resend API key`, a password field. The key is written to disk encrypted
  with the operating system's key store, and the page never gets it back: it
  learns only whether a key is kept. With a key kept, the field is empty with
  a placeholder of dots, its description says a key is kept, and a `Forget`
  button beside it removes the key. An empty field on `Save` leaves the kept
  key as it is.
- `Sender`, the address the mails come from: `cocoa@example.org`, or
  `cocoa <cocoa@example.org>`. The domain must be one verified in the Resend
  account, which only Resend can say; cocoa checks the form alone.

A value that is refused is said under the fields, in the error voice, and
nothing is saved. A save that worked is a `Settings saved.` notice.

## 46.2 Experiment Settings

Opened by `Settings`, a secondary button left of `Launch` in the head of a
Job or Campaign overview page (§13.1, §14). Its breadcrumbs are the
experiment's name, then `Settings`, and the experiment stays selected in the
Explorer.

One panel, `Mail`, with one field and `Save`:

- `Recipients`, a text area with one address per line. Commas, semicolons
  and spaces separate addresses too. An address given twice is kept once.
  Saved empty, the experiment has no recipients.

An experiment with no `[mail]` script still has the page, with a line that
says its reports cannot be mailed yet. When the mail account is not set, a
line says so, with a link to Settings (§46.1).

The recipients belong to the folder's path on this computer. A folder that is
moved or copied starts with none.

## 46.3 Where Mail Shows

- The Start page of an experiment with a `[mail]` script has a `Mail the
  report` switch (§15.1).
- A run page of such an experiment has a `Mail` row (§17, §18).
- An experiment with no `[mail]` script has neither.
