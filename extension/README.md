# CodieMind

**Dual memory for your coding assistant.** CodieMind remembers how you like your code and what your
team decided, keeps that memory consistent, puts the right parts of it (and of your own codebase)
into every prompt, and checks the generated code against your rules with program analysis.

Built as the Final Year Project of the CodieMind research project; the research benchmark behind
the verifiers is described in the project repository.

## What it does

| | |
|---|---|
| **Episodic Memory** | `@remember` preferences and `@decide` decisions with their reasons. Stored locally (SQLite records, ChromaDB vector index). |
| **Code Memory** | *Build Code Memory* indexes the project's functions, classes, interfaces and types. The closest ones go into each prompt, so answers reuse your names and helpers. Saving a file re-indexes just that file. |
| **Conflicts and duplicates** | Every new memory is checked against the stored ones first (rule detector plus model). A conflict card offers **Replace**, **Scope it…**, **Keep both** or **Cancel**. Nothing is overwritten without you. |
| **Scopes** | `@remember [src/web/**] Use fetch` applies a preference to part of the project. There it is always included and overrides conflicting project-wide preferences and decisions; the reply says what it overrode. |
| **Retrieval you can see** | Under each reply: the memories in context and which ones it cited, and the code snippets it used. Hover a memory to see *why*: relevance, importance and recency (weights 0.5 / 0.3 / 0.2). **Pin** a preference to keep it in every prompt. `@context` shows the whole assembled prompt. |
| **Check File Against My Preferences** | Runs the verifier of every checkable preference on the open file: syntax-tree and type-checker analysis in a sandbox, no model. Violations appear as editor warnings linked to the preference. Code blocks in replies have a Check button. |
| **Rule library** | 18 rules that come with a verifier (no console.log, avoid `any`, typed catch, named exports, early returns, verb-first names, …). |
| **Import and export rule files** | `.cursorrules`, `CLAUDE.md`, `AGENTS.md`, `.windsurfrules`, Copilot instructions become memories (checked for conflicts on the way in); memories export back to any of them. |
| **Apply with diff** | A reply's code is shown as a diff first. A function the file already has is replaced by name (keeping its `export`), new ones and missing imports are added. |
| **Memory insights** | Counts, checkable preferences, unresolved conflicts, categories, most-used and never-used memories, Code Memory size, the last rule check. |

## Getting started

1. Start the backend: `cd backend && uv run uvicorn app.main:app --port 8000`
   (set the model's API key in `backend/.env`).
2. Open the **CodieMind** view in the activity bar. The status bar shows the memory count.
3. Follow **Welcome → Get started with CodieMind**, or: import your rule file, build Code Memory,
   ask for code, then **Check file**.

Settings: `codiemind.backendUrl` (default `http://localhost:8000`), `codiemind.codeMemory.enabled`.

## Tests

`node test/test_rule_library.js` (every verifier fixture), `test_rule_files.js`, `test_smart_apply.js`,
`test_code_memory.js`; backend `uv run pytest`.
