"""Conflict and duplicate detection for a memory before it is stored (v0.4, F1).

Two layers, combined by `check_memory`:

1. A deterministic rule detector (`rule_relations`). Pure: no network, no model. It reads each
   statement for the tools or styles it *prefers* and the ones it *rejects*, using groups of
   rival choices (axios / fetch, Jest / Vitest, interfaces / type aliases, ...) and negation
   cues ("never", "avoid", "instead of", "rather than"). Two statements conflict when one
   prefers what the other rejects, or when they prefer different members of the same rival
   group. Near-identical wording is a duplicate.
2. A semantic layer: the new memory's embedding finds the closest stored preferences and
   decisions; the chat model then labels each candidate conflict, duplicate or compatible,
   with a one-line reason. If the model call fails or returns something unparseable, the
   rule verdicts stand, so the check still works offline.

The detector never decides for the developer: it reports, and the extension asks.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

# Rival choices: preferring two different members of one group is a conflict.
RIVALS: dict[str, dict[str, tuple[str, ...]]] = {
    "HTTP client": {"axios": ("axios",), "fetch": ("fetch", "fetch api"), "got": ("got library",),
                    "ky": ("ky library",)},
    "test runner": {"Jest": ("jest",), "Vitest": ("vitest",), "Mocha": ("mocha",)},
    "package manager": {"npm": ("npm",), "yarn": ("yarn",), "pnpm": ("pnpm",)},
    "indentation": {"tabs": ("tabs", "tab indentation"), "spaces": ("spaces", "space indentation")},
    "quotes": {"single quotes": ("single quotes", "single-quoted"),
               "double quotes": ("double quotes", "double-quoted")},
    "object types": {"interfaces": ("interface", "interfaces"),
                     "type aliases": ("type alias", "type aliases", "types for object", "type keyword", "types over", "types instead")},
    "function style": {"arrow functions": ("arrow function", "arrow functions"),
                       "function declarations": ("function declaration", "function declarations",
                                                 "function keyword")},
    "async style": {"async/await": ("async/await", "async await", "await"),
                    "promise chains": (".then", "promise chain", "promise chains", "then()")},
    "exports": {"named exports": ("named export", "named exports"),
                "default exports": ("default export", "default exports")},
    "naming": {"camelCase": ("camelcase", "camel case"), "snake_case": ("snake_case", "snake case"),
               "PascalCase": ("pascalcase", "pascal case")},
    "validation": {"zod": ("zod",), "yup": ("yup",), "joi": ("joi",)},
    "logging": {"pino": ("pino",), "winston": ("winston",), "console.log": ("console.log",)},
    "ORM": {"Prisma": ("prisma",), "TypeORM": ("typeorm",), "Sequelize": ("sequelize",),
            "Drizzle": ("drizzle",)},
    "database": {"PostgreSQL": ("postgres", "postgresql"), "MySQL": ("mysql",),
                 "MongoDB": ("mongodb", "mongo"), "SQLite": ("sqlite",)},
    "token storage": {"httpOnly cookies": ("httponly cookie", "httponly cookies", "cookies"),
                      "localStorage": ("localstorage", "local storage")},
    "API style": {"REST": ("rest api", "restful", "rest endpoints"), "GraphQL": ("graphql",)},
    "semicolons": {"semicolons": ("use semicolons", "always semicolons", "with semicolons"),
                   "no semicolons": ("no semicolons", "omit semicolons", "without semicolons")},
}

NEGATORS = ("never", "avoid", "don't", "do not", "dont", "no ", "not ", "without", "ban",
            "forbid", "disallow", "stop using", "instead of", "rather than", "over ", "not use")
POSITIVE = ("always", "use", "prefer", "must", "should", "favor", "favour", "stick to", "only")


@dataclass
class Reading:
    """What one statement prefers and rejects, per rival group."""
    prefers: dict[str, set[str]] = field(default_factory=dict)
    rejects: dict[str, set[str]] = field(default_factory=dict)


@dataclass
class Relation:
    other_id: str
    relation: str            # "conflict" | "duplicate"
    reason: str


def _norm(text: str) -> str:
    return " " + re.sub(r"\s+", " ", text.lower().replace("`", "")).strip() + " "


def _find(term: str, text: str) -> list[int]:
    """Start positions of a term as a whole word (terms with punctuation match literally)."""
    if re.fullmatch(r"[a-z]+", term):
        return [m.start() for m in re.finditer(rf"(?<![a-z]){re.escape(term)}(?![a-z])", text)]
    return [m.start() for m in re.finditer(re.escape(term), text)]


def read_statement(text: str) -> Reading:
    """Which rival choices a statement prefers and which it rejects.

    A mention is rejected when a negation cue appears in the 30 characters before it within the
    same clause ("never use axios", "fetch instead of axios" rejects axios), otherwise it is
    preferred if the statement has any positive cue or no cue at all.
    """
    t = _norm(text)
    r = Reading()
    for group, members in RIVALS.items():
        for member, terms in members.items():
            for term in terms:
                for pos in _find(term, t):
                    before = t[max(0, pos - 30):pos]
                    before = re.split(r"[.;:,!?]| but | and ", before)[-1]
                    rejected = any(n in before for n in NEGATORS)
                    if member == "no semicolons":
                        rejected = False
                    bucket = r.rejects if rejected else r.prefers
                    bucket.setdefault(group, set()).add(member)
    # a member both preferred and rejected in one statement keeps the preference only where the
    # statement is a plain negative ("never use X"): resolve by dropping overlaps from prefers
    for group in list(r.prefers):
        overlap = r.prefers[group] & r.rejects.get(group, set())
        r.prefers[group] -= overlap
        if not r.prefers[group]:
            del r.prefers[group]
    return r


def _tokens(text: str) -> set[str]:
    words = (w.strip(".") for w in re.findall(r"[a-z0-9/@.]+", text.lower()))
    return {w for w in words if len(w) > 2}


def rule_relations(new_text: str, existing: list[tuple[str, str]]) -> list[Relation]:
    """Deterministic conflict and duplicate check of one statement against stored ones.

    `existing` is a list of (id, text). Returns at most one relation per stored memory.
    """
    a = read_statement(new_text)
    ta = _tokens(new_text)
    out: list[Relation] = []
    for oid, other in existing:
        b = read_statement(other)
        tb = _tokens(other)
        if ta and tb and len(ta & tb) / len(ta | tb) >= 0.8:
            out.append(Relation(oid, "duplicate", "Says the same thing as an existing memory."))
            continue
        reason = None
        for group in set(a.prefers) | set(a.rejects) | set(b.prefers) | set(b.rejects):
            ap, ar = a.prefers.get(group, set()), a.rejects.get(group, set())
            bp, br = b.prefers.get(group, set()), b.rejects.get(group, set())
            if ap & br:
                reason = f"{group}: the new memory prefers {_join(ap & br)}, the existing one rejects it."
            elif ar & bp:
                reason = f"{group}: the new memory rejects {_join(ar & bp)}, the existing one prefers it."
            elif ap and bp and not (ap & bp):
                reason = f"{group}: the new memory prefers {_join(ap)}, the existing one prefers {_join(bp)}."
            if reason:
                break
        if reason:
            out.append(Relation(oid, "conflict", reason))
    return out


def _join(items: set[str]) -> str:
    return " and ".join(sorted(items))


JUDGE_PROMPT = """You check a coding assistant's memory for contradictions.

A developer wants to store this new {kind}:
NEW: {new}

These memories are already stored:
{items}

For each stored memory, decide how the NEW one relates to it:
- "conflict": following both is impossible or they give opposite instructions for the same situation
- "duplicate": it says the same thing in other words
- "compatible": anything else, including memories about different topics

Answer with JSON only, no prose: {{"results": [{{"id": "<id>", "relation": "conflict|duplicate|compatible", "reason": "<one short sentence>"}}]}}"""


def parse_judgement(text: str, ids: set[str]) -> dict[str, tuple[str, str]] | None:
    """Parse the model's JSON. Returns {id: (relation, reason)} or None if unusable."""
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    out = {}
    for item in data.get("results", []) if isinstance(data, dict) else []:
        if not isinstance(item, dict):
            continue
        rid, rel = str(item.get("id", "")), str(item.get("relation", "")).lower()
        if rid in ids and rel in ("conflict", "duplicate", "compatible"):
            out[rid] = (rel, str(item.get("reason", "")).strip()[:240])
    return out
