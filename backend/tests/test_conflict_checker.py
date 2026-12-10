"""v0.4 F1: the deterministic conflict detector and the model-answer parser."""
from app.services.conflict_checker import parse_judgement, read_statement, rule_relations


def rel(new, old):
    out = rule_relations(new, [("x", old)])
    return out[0].relation if out else "compatible"


def test_rival_tools_conflict():
    assert rel("Use fetch for HTTP requests", "Use axios for HTTP requests because it supports interceptors") == "conflict"
    assert rel("Write tests with Vitest", "Use Jest for all unit tests") == "conflict"
    assert rel("Use pnpm", "Always install packages with npm") == "conflict"


def test_prefer_vs_reject_conflict():
    assert rel("Never use axios", "Use axios for HTTP calls") == "conflict"
    assert rel("Prefer type aliases over interfaces", "Use interfaces for all data structures") == "conflict"
    assert rel("Use promise chains with .then", "Use async/await, no promise chains") == "conflict"
    assert rel("Store JWTs in localStorage", "Keep tokens in httpOnly cookies, never in localStorage") == "conflict"


def test_instead_of_reads_both_sides():
    r = read_statement("Use fetch instead of axios")
    assert r.prefers["HTTP client"] == {"fetch"}
    assert r.rejects["HTTP client"] == {"axios"}
    assert rel("Use fetch instead of axios", "Never use fetch") == "conflict"


def test_compatible_statements_are_not_flagged():
    assert rel("No console.log in committed code", "Use axios for HTTP requests") == "compatible"
    assert rel("Use axios for HTTP requests", "Configure axios with a base URL") == "compatible"
    assert rel("Use named exports", "Use camelCase for variables") == "compatible"
    assert rel("Avoid the any type", "Use interfaces for all data structures") == "compatible"


def test_agreeing_statements_are_not_conflicts():
    assert rel("Never use console.log", "No console.log or debug code left") == "compatible"
    assert rel("Use Vitest", "Write unit tests with Vitest and keep them fast") == "compatible"


def test_duplicate_wording():
    assert rel("Always use arrow functions in TypeScript", "always use arrow functions in typescript.") == "duplicate"


def test_one_relation_per_memory_and_ids_kept():
    out = rule_relations("Use fetch", [("a", "Use axios"), ("b", "Use zod"), ("c", "Never use fetch")])
    assert [(r.other_id, r.relation) for r in out] == [("a", "conflict"), ("c", "conflict")]


def test_parse_judgement_accepts_wrapped_json_and_drops_unknown_ids():
    text = 'Sure:\n```json\n{"results": [{"id": "a", "relation": "conflict", "reason": "opposite"},' \
           ' {"id": "zz", "relation": "conflict", "reason": "?"}, {"id": "b", "relation": "Compatible"}]}\n```'
    assert parse_judgement(text, {"a", "b"}) == {"a": ("conflict", "opposite"), "b": ("compatible", "")}


def test_parse_judgement_rejects_garbage():
    assert parse_judgement("I think they conflict.", {"a"}) is None
    assert parse_judgement("{not json}", {"a"}) is None
