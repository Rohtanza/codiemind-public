"""POST /memory/check: conflict and duplicate check before a memory is stored (v0.4, F1).

Read-only: it stores nothing and changes no existing memory. The extension calls it before
@remember / @decide and lets the developer choose Replace, Keep both or Cancel.
"""
from __future__ import annotations

import logging
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.chroma_client import get_decisions_collection, get_preferences_collection
from app.db import get_session
from app.llm_client import LLMClient, get_llm_client
from app.models import Decision, Preference
from app.services.conflict_checker import JUDGE_PROMPT, parse_judgement, rule_relations

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/memory", tags=["memory"])

SIMILAR = 0.45          # cosine similarity above which a stored memory is a semantic candidate
PER_COLLECTION = 4      # nearest neighbours taken from each collection


class CheckRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)
    kind: Literal["preference", "decision"] = "preference"
    rationale: str | None = Field(default=None, max_length=2000)
    use_model: bool = True


class Finding(BaseModel):
    id: str
    kind: Literal["preference", "decision"]
    content: str
    rationale: str | None = None
    relation: Literal["conflict", "duplicate"]
    reason: str
    similarity: float | None = None
    source: Literal["model", "rules"]


class CheckResponse(BaseModel):
    findings: list[Finding]
    checked: int                      # stored memories considered
    model_used: bool


class ConflictPair(BaseModel):
    a_id: str
    a_content: str
    b_id: str
    b_content: str
    relation: Literal["conflict", "duplicate"]
    reason: str


class ConflictScan(BaseModel):
    pairs: list[ConflictPair]
    memories: int


@router.get("/conflicts", response_model=ConflictScan, summary="Unresolved conflicts among stored memories")
async def scan_conflicts(session: AsyncSession = Depends(get_session)) -> ConflictScan:
    """Pairwise rule check over every stored memory (no model call, so it is instant and free).
    Shows conflicts the developer chose to keep ("Keep both") or that predate the check."""
    prefs = (await session.execute(select(Preference))).scalars().all()
    decs = (await session.execute(select(Decision))).scalars().all()
    items = [(p.id, p.content) for p in prefs] + [(d.id, f"{d.content} because {d.rationale}") for d in decs]
    shown = {p.id: p.content for p in prefs} | {d.id: d.content for d in decs}
    # where each memory applies: None = the whole project, else a path glob
    scope = {p.id: (p.scope_path if p.scope_type == "path" else None) for p in prefs} | {d.id: None for d in decs}
    pairs: list[ConflictPair] = []
    for i, (aid, atext) in enumerate(items):
        for r in rule_relations(atext, items[i + 1:]):
            # a scoped memory does not conflict with one that applies elsewhere: where its scope
            # matches it overrides the project-wide one (narrower wins), so the pair is resolved
            if r.relation == "conflict" and (scope[aid] or scope[r.other_id]) and scope[aid] != scope[r.other_id]:
                continue
            pairs.append(ConflictPair(a_id=aid, a_content=shown[aid], b_id=r.other_id, b_content=shown[r.other_id],
                                      relation=r.relation, reason=r.reason))
    return ConflictScan(pairs=pairs, memories=len(items))


def _nearest(collection, embedding: list[float]) -> dict[str, float]:
    count = collection.count()
    if not count:
        return {}
    res = collection.query(query_embeddings=[embedding], n_results=min(PER_COLLECTION, count))
    return {i: max(0.0, 1.0 - d) for i, d in zip(res["ids"][0], res["distances"][0])}


@router.post("/check", response_model=CheckResponse, summary="Check a memory for conflicts and duplicates")
async def check_memory(
    payload: CheckRequest,
    session: AsyncSession = Depends(get_session),
    llm: LLMClient = Depends(get_llm_client),
) -> CheckResponse:
    prefs = (await session.execute(select(Preference))).scalars().all()
    decs = (await session.execute(select(Decision))).scalars().all()
    stored: dict[str, tuple[str, str, str | None]] = {}
    for p in prefs:
        stored[p.id] = ("preference", p.content, None)
    for d in decs:
        stored[d.id] = ("decision", d.content, d.rationale)
    if not stored:
        return CheckResponse(findings=[], checked=0, model_used=False)

    new_text = payload.content + (f" because {payload.rationale}" if payload.rationale else "")

    # layer 1: rules over every stored memory (decisions are read with their rationale)
    rules = {r.other_id: r for r in rule_relations(
        new_text, [(i, c + (f" because {r}" if r else "")) for i, (_, c, r) in stored.items()])}

    # layer 2: semantic neighbours, judged by the model
    similarity: dict[str, float] = {}
    judged: dict[str, tuple[str, str]] | None = None
    if payload.use_model:
        try:
            emb = await llm.generate_embedding(new_text)
            similarity.update(_nearest(get_preferences_collection(), emb))
            similarity.update(_nearest(get_decisions_collection(), emb))
            candidates = [i for i in stored if similarity.get(i, 0) >= SIMILAR or i in rules]
            if candidates:
                items = "\n".join(
                    f'- id={i} ({stored[i][0]}): {stored[i][1]}'
                    + (f" (because {stored[i][2]})" if stored[i][2] else "") for i in candidates)
                answer = await llm.chat_completion(JUDGE_PROMPT.format(
                    kind=payload.kind, new=new_text, items=items))
                judged = parse_judgement(answer, set(candidates))
        except Exception as exc:                       # offline, quota, bad key: rules still answer
            logger.warning("memory check fell back to rules: %s", exc)
            judged = None

    findings: list[Finding] = []
    for i, (kind, content, rationale) in stored.items():
        rel = reason = None
        source = "rules"
        if judged is not None and i in judged and judged[i][0] != "compatible":
            rel, reason = judged[i]
            source = "model"
        elif i in rules and (judged is None or i not in judged or judged[i][0] != "compatible"
                             or rules[i].relation == "duplicate"):
            # a rule hit stands unless the model looked at it and called it compatible
            # (exception: exact duplicates, which the rule decides on wording alone)
            rel, reason = rules[i].relation, rules[i].reason
        if rel:
            findings.append(Finding(id=i, kind=kind, content=content, rationale=rationale,
                                    relation=rel, reason=reason or "",
                                    similarity=round(similarity[i], 3) if i in similarity else None,
                                    source=source))
    findings.sort(key=lambda f: (f.relation != "conflict", -(f.similarity or 0)))
    return CheckResponse(findings=findings[:5], checked=len(stored), model_used=judged is not None)
