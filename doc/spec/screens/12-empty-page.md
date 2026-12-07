# 12. Empty Page

The main region's page when no experiment is selected — the front door:
every launch lands here (architecture §32), so it is seen daily and must
stay calm at the thousandth viewing.

It is a **centred brand moment**, not a note in a corner: the app's mark
above the wordmark `cocoa`, together at the optical centre of the main
region, and one line of state hanging beneath them. The Explorer still
holds the next action — the line points there — but the daily open earns
a moment of identity before the work starts. Everything else about the
page's restraint stands: no enclosing panel around the brand, no
decorative divider. The mark is the exception to "no illustration", and only
because it is not one: it is the same object the dock shows, at 76px,
inline from `build/icon.svg` and painted from `--mark-tile` /
`--mark-bean` — the one pair identical in both schemes, because an icon
that re-tints per theme is a different icon.

Below it the wordmark: lowercase `cocoa`, 42px/1 semibold,
letter-spacing −0.02em, 18px under the mark, in the **ordinary text
colour** — the mark carries the brand's colour, so the word does not
have to, and a second coloured element beside it would be two things
competing to be looked at first. Neither is selectable. The pair sits in
the middle row of a 1fr / auto / 1.618fr grid, the golden section (~38%
down), and does not move between states; only the line under it changes,
with no transition. State lines are 14px/22 in the muted colour, centred,
max-width 520px, 18px below the wordmark. This page alone escapes the
reading column: it centres in the whole visible region. The activity
bar's small mark (§8.2) comes back here from anywhere.

**Starting** — the backend has not answered yet. An inline 14px
`LoaderCircle` leads the line, turning once per 1600ms (static under
reduced motion); the state is a polite live region marked busy.

```text
            ▣
          cocoa
     ⟳ Reading the experiment folders.
```

**No workspace** — the window has no directory yet: a first launch, or a
launch whose directories are all gone. The button is the only accent on the
page, and opens the operating system's folder picker (§11.5).

```text
                          ▣
                        cocoa
   No folder is open. Open the folder that holds your experiments.

                    [Open Folder]
```

**No experiments** — the workspace holds none. An ordinary absence, never an
error: no warning treatment, no alert role. The line says where cocoa looked.

```text
                          ▣
                        cocoa
     No experiments in ~/experiments. cocoa looks for a cocoa.toml
          in this folder and up to two levels below it.

                    [Open Folder]
```

**Experiments exist, none selected** — the state seen every day. Below
the line, at a distance (28px), the glance: three small panels in a row,
each a sign, a number and its noun — campaigns and jobs with their kind's
sign in the kind's colour (§11.4), active runs with the activity sign,
turning blue while anything runs. Not clickable. Zero-value tiles stay,
so the row keeps one shape from launch to launch; screen readers hear
one list, `2 campaigns, 4 jobs, 1 active run`. When both counts are zero
this state never shows — the previous one does.

```text
                    ▣
                  cocoa
Select an experiment in the Explorer to begin.

  [≋ 2 campaigns]  [⚗ 4 jobs]  [∿ 1 active run]
```
