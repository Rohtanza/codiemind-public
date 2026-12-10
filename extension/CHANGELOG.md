# Changelog

## 0.4.0 (2026-12-10)

Added after the FYP-2 final report, in response to panel feedback. The backend measured by the
Stage 6 benchmark is tagged `stage6-system-under-test` (fingerprint `e83a6d38e280d60c`); this
version adds to it and changes nothing it measured.

- **Conflict and duplicate detection.** `@remember`, `@decide`, the rule library and rule-file
  import check each new memory against the stored ones before saving (backend
  `POST /memory/check`: a deterministic rule detector plus the nearest memories judged by the
  model; rules answer when the model is unavailable). A conflict card offers Replace, Keep both
  or Cancel; nothing is stored until the developer chooses.
- **Rule library.** 18 rules with verifiers from the benchmark (HELD verifiers only, copied with
  their sha256). A rule added from the library stays checkable.
- **Check File Against My Preferences.** Runs every checkable preference's verifier on the open
  file in a sandbox (no network, clock or file writes) and shows each violation as an editor
  warning linked to the preference; a chat card lists every rule as followed, broken or not
  applicable. Code blocks in replies have a Check button.
- **Import and export rule files.** `.cursorrules`, `CLAUDE.md`, `AGENTS.md`, `.windsurfrules` and
  Copilot instructions become preferences (checked for conflicts); memories export back to
  `AGENTS.md`, `CLAUDE.md` or `.cursorrules`.
- **Memory insights.** Counts, checkable preferences, unresolved conflicts and duplicates (with
  Keep this one), categories, most-used and never-retrieved memories, the last rule check.
- **Why this memory?** Hover a memory chip under a reply: relevance, importance and recency with
  their fixed weights (0.5 / 0.3 / 0.2) and the score. The chat response now carries this
  breakdown (`retrieval`).
- **Pin a preference.** A pinned preference is always placed in the prompt, whatever its score
  (`pinned_preference_ids` on `/chat`; without pins retrieval is exactly as measured).
- **Apply with diff.** A code block's Apply button shows the change as a diff first. Declarations
  the file already has are replaced by name (keeping their `export`), new ones and missing
  imports are added; other code goes into the selection or at the cursor.
- **Get started walkthrough** (Welcome page), five steps with actions.
- **Code Memory** (the second half of the dual memory). *Build Code Memory for This Workspace*
  splits the project into one chunk per function, class, interface or type (TypeScript parser;
  top-level def/class for Python), embedded by the backend (`/code/*`). The closest chunks fill
  prompt slot 4, with a boost for the file being edited; saving a file re-indexes only that file
  and unchanged chunks are not re-embedded. Replies list the code snippets they used.
- **Scopes.** A preference can apply to part of the project: `@remember [src/web/**] Use fetch`,
  or **Scope it…** on a conflict card. It applies only to matching files, is always included
  there, and overrides the project-wide preferences and decisions it conflicts with; the reply
  says what was overridden.
- Tests: `test/test_rule_library.js` (245 verifier fixtures), `test/test_rule_files.js`,
  `test/test_smart_apply.js`, `test/test_code_memory.js`, backend `tests/test_conflict_checker.py` and
  `tests/test_pinned_selection.py`, `tests/test_scopes_and_code.py`.

## 0.3.0 (2026-11-10)

- Inline editing of stored memories in the Memories view.
