# Gridlock Branch, PR & GitHub CLI Workflow (`samasastudio/gridlock`)

Issues, specs, and pull requests for `samasastudio/gridlock` live on GitHub.

## Branch, Stacked PR & Review Workflow

1. **Scope Vertical PR Slices Upfront**: Scope each ticket so one PR maps to one vertical slice cleanly under `800` changed lines (`<= 650-700` initial target to leave review headroom). Keep wide mechanical refactors (such as codebase-wide renames) in a single GitHub issue executed via stacked expand/migrate/contract PRs.
2. **Branch per Ticket**: Switch to a dedicated branch (`git switch -c feat/<issue>-<slug>`, `fix/<issue>-<slug>`, or `chore/<slug>`). `.githooks/pre-commit` enforces numeric GitHub issue IDs on `feat/` and `fix/` branches, blocks direct commits to `main`, and runs `npm run lint` (`tsc -b` + architecture/type-hygiene checks).
3. **Stay Within `<= 800` Lines & Check Working Tree Early**: Run `PR_BASE_REF=<base> npm run check:pr-size -- --working-tree` during implementation and `PR_BASE_REF=<base> npm run check:pr-size` before opening or updating a PR. Pure whole-file deletions (`git diff -M20%` status `D`, excluding renames and partial-file edits) do not count against the `<= 800`-line authored budget, while deleted file and line totals remain reported in `check:pr-size` output; insertions, untracked files, renames, and edits to existing files (including large partial-file deletions inside shared test files) remain strictly capped (`> 700` warns) and should be budgeted as dedicated slices upfront. Never compress readability to fit under `800`; stack vertical PRs (`#N part 1/k..k/k`) when needed:
   - Branch slice `k` from slice `k - 1` and pass `--base <slice-(k-1)-branch>` to `gh pr create` so each PR compiles cleanly and passes `npm run verify` on its own.
   - Use `Part of #<issue>` on earlier slices and reserve `Closes #<issue>` (plus `ROADMAP.md` completion checkboxes) strictly for the final slice `k/k`.
   - When amending an earlier slice, transplant downstream slices via `git rebase --onto <new-parent-sha> <old-parent-sha> <slice-branch>`.
   - `delete_branch_on_merge` is enabled on `samasastudio/gridlock`: omit `-d` / `--delete-branch` when merging via CLI so client-side branch deletion does not race GitHub auto-retargeting stacked PRs onto `main`. Merge stacked PRs bottom-up with `--merge` (not `--squash`, which rewrites parent SHAs and triggers conflicts on retargeted children) and wait until each child reports `baseRefName == "main"` and `mergeable == "MERGEABLE"` before merging it.
4. **Verification**: Run `npm run verify` and review against the GitHub issue, [`ROADMAP.md`](../ROADMAP.md), [`CODING_STANDARDS.md`](../CODING_STANDARDS.md), [`GLOSSARY.md`](../GLOSSARY.md), and [`docs/adr/`](./adr/).
5. **PR Body & Widget Publish Conventions**:
   - When opening a PR via `gh pr create`, include `## Summary`, `## Evidence`, and `## Merge Danger`. Keep `gh pr merge` for human approval.
   - **Widget Package Publish Timing (`@samasastudio/gridlock-widgets`)**: Verify downstream integration in `samasastudio/profile-site` against a local `npm pack` tarball until the `gridlock` PR stack passes review; publish the immutable GitHub Packages version once right before merge.

## `gh` 2.46 CLI Notes

On `gh` 2.46, always pass `--json` on `gh issue view` / `gh pr view` and use REST `PATCH`/`POST`/`DELETE` instead of `gh issue edit` / `gh pr edit` (which hit sunset Classic Projects GraphQL errors):

- **Read issue / PR**: `gh issue view <n> --json number,title,state,body,labels,comments` and `gh pr view <n> --json number,title,state,baseRefName,headRefName,body,labels,comments,files`
- **Avoid GraphQL node blowups on `gh pr list`**: omit `commits` from `--json` and keep `--limit <= 50` when requesting nested fields.
- **Edit title/body (REST `PATCH`)**: `gh api repos/samasastudio/gridlock/issues/<n> -X PATCH -F body=@/tmp/body.md` (or `/pulls/<n>`)
- **Find unblocked issues**: `gh api --paginate 'repos/samasastudio/gridlock/issues?state=open' --jq '.[] | select(.pull_request == null and .issue_dependencies_summary.blocked_by == 0) | "#\(.number): \(.title) (\(.html_url))"'`
- **Sub-issues & blocking edges**: use REST `/sub_issues` and `/dependencies/blocked_by` with numeric database IDs (`gh api repos/samasastudio/gridlock/issues/<n> --jq .id`).
