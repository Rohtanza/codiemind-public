"""v0.4: path scopes (glob matching, narrower wins) and Code Memory in slot 4."""
from types import SimpleNamespace

from app.services.chat_service import _apply_scopes
from app.services.context_assembler import SLOT4_PLACEHOLDER, assemble
from app.services.preference_scorer import ScoredPreference, glob_match


def test_glob_match():
    assert glob_match("src/web/**", "src/web/api/client.ts")
    assert glob_match("src/web/**", "src/web/x.ts")
    assert glob_match("src/web/", "src/web/a/b.ts")
    assert glob_match("**/*.test.ts", "tests/unit/task.test.ts")
    assert glob_match("**/*.test.ts", "task.test.ts")
    assert glob_match("src/*.ts", "src/index.ts")
    assert not glob_match("src/*.ts", "src/services/a.ts")
    assert not glob_match("src/web/**", "src/server/web.ts")
    assert not glob_match("", "src/a.ts")


def sp(pid, text, scope="project", path=None, score=0.5):
    pref = SimpleNamespace(id=pid, content=text, scope_type=scope, scope_path=path, importance=5, category="tool")
    return ScoredPreference(preference=pref, score=score, relevance=0, importance=0, recency=0)


def test_scoped_preference_overrides_conflicting_project_one():
    kept, over = _apply_scopes([sp("a", "Use axios for HTTP requests"), sp("b", "Use camelCase"),
                                sp("w", "Use fetch for HTTP requests", "path", "src/web/**")])
    assert [s.preference.id for s in kept] == ["b", "w"]
    assert over == [{"id": "a", "content": "Use axios for HTTP requests", "by_id": "w",
                     "by_content": "Use fetch for HTTP requests", "scope_path": "src/web/**"}]


def test_no_scoped_preferences_changes_nothing():
    items = [sp("a", "Use axios"), sp("b", "Use fetch")]
    kept, over = _apply_scopes(items)
    assert kept == items and over == []


def test_scope_note_in_prompt():
    p = assemble("q", [sp("w", "Use fetch", "path", "src/web/**")], [], [])
    assert "applies to src/web/** and overrides project-wide preferences there" in p.text


def test_code_chunks_fill_slot_4_and_absent_chunks_change_nothing():
    plain = assemble("q", [], [], [])
    assert SLOT4_PLACEHOLDER in plain.text
    chunk = SimpleNamespace(path="src/services/taskService.ts", name="changeStatus", kind="function",
                            start=10, end=20, text="export const changeStatus = async () => {}")
    with_code = assemble("q", [], [], [], code_chunks=[chunk])
    assert "--- src/services/taskService.ts :: function changeStatus (lines 10-20)" in with_code.text
    assert SLOT4_PLACEHOLDER not in with_code.text
    assert "reuse its names, types and helpers" in with_code.text
    assert with_code.slots[3].tokens > 0 and plain.slots[3].tokens == 0


def test_scoped_preference_overrides_conflicting_decision():
    from app.services.chat_service import _override_decisions
    dec = SimpleNamespace(id="d1", content="Use axios for HTTP requests", rationale="it supports interceptors")
    other = SimpleNamespace(id="d2", content="Validate input with zod", rationale="typed schemas")
    kept, over = _override_decisions([sp("w", "Use fetch for HTTP calls", "path", "src/web/**")], [dec, other])
    assert [d.id for d in kept] == ["d2"]
    assert over[0]["id"] == "d1" and over[0]["scope_path"] == "src/web/**"
    same, none = _override_decisions([sp("a", "Use fetch")], [dec])     # a project-wide preference overrides nothing
    assert same == [dec] and none == []


def test_conflict_scan_treats_a_scoped_override_as_resolved():
    import asyncio
    from app.routers.check import scan_conflicts

    class Rows:
        def __init__(self, xs): self.xs = xs
        def scalars(self): return self
        def all(self): return self.xs

    class Session:
        def __init__(self, prefs, decs): self.calls = [prefs, decs]
        async def execute(self, _q): return Rows(self.calls.pop(0))

    pref = lambda i, t, st="project", sp=None: SimpleNamespace(id=i, content=t, scope_type=st, scope_path=sp)
    dec = SimpleNamespace(id="d", content="Use axios for HTTP requests", rationale="interceptors")
    scoped = asyncio.run(scan_conflicts(Session([pref("w", "Use fetch for HTTP calls", "path", "src/web/**")], [dec])))
    assert scoped.pairs == []                                    # scoped: resolved, not a conflict
    plain = asyncio.run(scan_conflicts(Session([pref("w", "Use fetch for HTTP calls")], [dec])))
    assert [p.relation for p in plain.pairs] == ["conflict"]     # project-wide: a real conflict
