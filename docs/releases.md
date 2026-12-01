# Releases

Every milestone ends in a release. A tag names the app and the version:

- `bala-palana-<major>.<minor>` — a milestone release, e.g. `bala-palana-0.1`.
- `bala-palana-<major>.<minor>.<patch>` — a fix shipped on top of one, e.g. `bala-palana-0.1.1`.

No `v` prefix. `package.json#version` carries the same number without the name (`0.1.0` for `bala-palana-0.1`). Milestones bump the minor number (M0 → 0.1, M1 → 0.2, and so on); fixes between milestones bump the patch number.

## Releases

| Tag | Date | Milestone | What shipped |
|---|---|---|---|
| `bala-palana-0.7` | 2026-12-01 | M6–M7 | The rest of the child profile and fees: a Health tab where every adult sees medical alerts and coordinators, management and admin see the full record; Documents uploaded from a camera or file through private signed links, with restricted kinds hidden; Family with guardians, siblings through shared guardians and education history; Skills & achievements by area, level and result. Fees adds dues and any number of payments per child and year, an optional receipt photo, voiding a payment, and a Pending fees screen for admin, management and coordinators; teachers never see them. |
| `bala-palana-0.6` | 2026-11-28 | M5 | Admissions: an enquiry board shows every applicant as stage tabs with counts on a phone and kanban columns on desktop, with the closed stages folded away; a coordinator records enquiries, interviews, notes and next actions, moves an enquiry between stages, and converts an applicant to a student with consent, joining date and grade. The admission history stays on the child's profile and in the Journey after conversion. |
| `bala-palana-0.5` | 2026-11-27 | M4 | Academics: bulk marks entry for a whole class from one screen, saving row by row and remembering the maximum per subject and term; a child's profile gains an Academics tab with a subject × term table for every year, a percentage trend per subject and the open concerns by subject; a new Grade summary report shows per-subject averages by grade and term with a chart, a table and CSV download. |
| `bala-palana-0.4` | 2026-11-27 | M3 | Duties: the calendar fills itself in half-month cycles the admin can edit, split, merge, pause or skip; the board holds each duty's teams with leads and mid-cycle dates, moving children by tap or drag, and copies the previous cycle in one press; "Who was on duty" answers a duty and a day; the profile gains a Responsibilities & duties tab. |
| `bala-palana-0.3` | 2026-11-26 | M2 | Observations and follow-ups: a child's profile has a Journey tab that lists their history under academic-year headings with a category filter, and tapping a row opens the entry with its thread, where a follow-up or corrective action can be added and the item closed or reopened. Home shows the follow-ups due in the next week for the signed-in person and how many children need attention; a new Needs attention screen says who needs a look and why. |
| `bala-palana-0.2` | 2026-11-26 | M1 | Voice-note feedback: a floating mic on every page records up to three minutes with preview and re-record; the admin plays notes back, sees the page context and transcript state, and triages them. |
| `bala-palana-0.1` | 2026-11-25 | M0 | Skeleton: sign-in and permissions, the full domain schema, children list/profile/add/edit, settings (users, lists, preferences), CSV import, and the end-to-end smoke. Shipped together with the entries domain and the quick observation screen (M2-01, M2-02). Live at <https://bala-palana.vercel.app>. |

## Procedure

1. Merge the milestone's last task PR (the milestone wrap-up in [AGENTS.md](../AGENTS.md#7-milestone-wrap-up-integrator)).
2. In one `chore/release-<version>` PR: set `package.json#version`, add the row to the table above, and update the status line in [README](../README.md).
3. Merge it, then tag the merge commit and push the tag:
   ```sh
   git tag bala-palana-0.1 <merge-commit>
   git push origin bala-palana-0.1
   ```
4. Create the GitHub Release from that tag, with the table row as its notes:
   ```sh
   gh release create bala-palana-0.1 --title "bala-palana 0.1" --notes-file <notes.md>
   ```

A fix between milestones follows the same steps with a patch version, and does not change the table's milestone column.

## Rules

- A published tag is never moved, deleted or re-pointed; fix forward with the next patch.
- A release tag always points at a commit on `main` that CI passed.
- The GitHub Release notes are written for the gurukula: what changed and what to try, no internal process.
