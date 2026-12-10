"""Code Memory (v0.4): the second half of the dual memory.

Episodic Memory holds what the developer said (preferences, decisions). Code Memory holds what the
project's code is: its functions, classes, interfaces and types, one chunk each, embedded so the
chunks closest to a request can fill prompt slot 4 ("Code Context"). The extension splits files into
chunks with the TypeScript parser (or by top-level `def`/`class` for Python) and sends them here;
re-indexing a file replaces its chunks, and unchanged chunks keep their embedding.
"""
from __future__ import annotations

import asyncio
import hashlib
from dataclasses import dataclass
from typing import Any

from app.chroma_client import _get_or_create

CODE_COLLECTION = "code"
EMBED_CHARS = 2000          # text embedded per chunk (signature and the start of the body)
CONCURRENCY = 8


@dataclass
class CodeChunk:
    id: str
    path: str
    name: str
    kind: str
    start: int
    end: int
    text: str
    similarity: float = 0.0


def collection():
    return _get_or_create(CODE_COLLECTION)


def chunk_id(workspace: str, path: str, name: str, kind: str, start: int) -> str:
    return hashlib.sha1(f"{workspace}\0{path}\0{kind}\0{name}\0{start}".encode()).hexdigest()


def text_hash(text: str) -> str:
    return hashlib.sha1(text.encode()).hexdigest()


def embed_text(path: str, name: str, kind: str, text: str) -> str:
    return f"{kind} {name} in {path}\n{text[:EMBED_CHARS]}"


async def index_files(llm: Any, workspace: str, files: list[dict]) -> dict:
    """Replace the chunks of each given file. Returns counts of added, kept and removed chunks."""
    col = collection()
    paths = [f["path"] for f in files]
    existing = col.get(where={"$and": [{"workspace": workspace}, {"path": {"$in": paths}}]}, include=["metadatas"]) if paths else {"ids": []}
    old = {i: m for i, m in zip(existing["ids"], existing.get("metadatas") or [])}

    wanted: dict[str, dict] = {}
    for f in files:
        for c in f.get("chunks", []):
            cid = chunk_id(workspace, f["path"], c["name"], c["kind"], c["start"])
            wanted[cid] = {**c, "path": f["path"], "language": f.get("language", "")}

    removed = [i for i in old if i not in wanted]
    if removed:
        col.delete(ids=removed)
    todo = [(cid, c) for cid, c in wanted.items() if old.get(cid, {}).get("hash") != text_hash(c["text"])]

    sem = asyncio.Semaphore(CONCURRENCY)

    async def embed(cid: str, c: dict):
        async with sem:
            return cid, c, await llm.generate_embedding(embed_text(c["path"], c["name"], c["kind"], c["text"]))

    results = await asyncio.gather(*(embed(cid, c) for cid, c in todo))
    if results:
        col.upsert(
            ids=[cid for cid, _, _ in results],
            embeddings=[e for _, _, e in results],
            documents=[c["text"] for _, c, _ in results],
            metadatas=[{
                "workspace": workspace, "path": c["path"], "name": c["name"], "kind": c["kind"],
                "start": int(c["start"]), "end": int(c["end"]), "language": c["language"],
                "hash": text_hash(c["text"]),
            } for _, c, _ in results],
        )
    return {"added": len(results), "kept": len(wanted) - len(results), "removed": len(removed), "chunks": len(wanted)}


def remove_files(workspace: str, paths: list[str]) -> int:
    col = collection()
    got = col.get(where={"$and": [{"workspace": workspace}, {"path": {"$in": paths}}]})
    if got["ids"]:
        col.delete(ids=got["ids"])
    return len(got["ids"])


def clear(workspace: str) -> int:
    col = collection()
    got = col.get(where={"workspace": workspace})
    if got["ids"]:
        col.delete(ids=got["ids"])
    return len(got["ids"])


def stats(workspace: str) -> dict:
    got = collection().get(where={"workspace": workspace}, include=["metadatas"])
    files = {m["path"] for m in got.get("metadatas") or []}
    return {"chunks": len(got["ids"]), "files": len(files)}


SAME_FILE_BOOST = 0.1      # code in the file being edited is usually the most useful context


def search(embedding: list[float], workspace: str, k: int = 3, min_similarity: float = 0.25,
           prefer_path: str | None = None) -> list[CodeChunk]:
    """The `k` chunks most similar to the request (ranked with a small boost for the file being
    edited), above a similarity floor."""
    col = collection()
    n = col.count()
    if not n:
        return []
    res = col.query(query_embeddings=[embedding], n_results=min(n, k * 6), where={"workspace": workspace},
                    include=["metadatas", "documents", "distances"])
    found: list[tuple[float, CodeChunk]] = []
    for cid, meta, doc, dist in zip(res["ids"][0], res["metadatas"][0], res["documents"][0], res["distances"][0]):
        sim = max(0.0, 1.0 - dist)
        if sim < min_similarity:
            continue
        rank = sim + (SAME_FILE_BOOST if prefer_path and meta["path"] == prefer_path else 0.0)
        found.append((rank, CodeChunk(id=cid, path=meta["path"], name=meta["name"], kind=meta["kind"],
                                      start=int(meta["start"]), end=int(meta["end"]), text=doc, similarity=round(sim, 4))))
    found.sort(key=lambda x: x[0], reverse=True)
    return [c for _, c in found[:k]]
