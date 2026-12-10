"""Code Memory endpoints (v0.4): index a workspace's code, inspect it, search it."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app import code_memory
from app.llm_client import LLMClient, get_llm_client

router = APIRouter(prefix="/code", tags=["code memory"])


class ChunkIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    kind: str = Field(..., max_length=40)
    start: int = Field(..., ge=1)
    end: int = Field(..., ge=1)
    text: str = Field(..., min_length=1, max_length=20_000)


class FileIn(BaseModel):
    path: str = Field(..., min_length=1, max_length=500)
    language: str = ""
    chunks: list[ChunkIn] = Field(default_factory=list, max_length=400)


class IndexRequest(BaseModel):
    workspace: str = Field(..., min_length=1, max_length=200)
    files: list[FileIn] = Field(..., max_length=500)


class RemoveRequest(BaseModel):
    workspace: str = Field(..., min_length=1, max_length=200)
    paths: list[str] | None = None          # None clears the whole workspace


class SearchRequest(BaseModel):
    workspace: str
    query: str = Field(..., min_length=1, max_length=4000)
    k: int = Field(default=3, ge=1, le=10)


@router.post("/index", summary="Index (or re-index) files: their chunks replace the stored ones")
async def index(payload: IndexRequest, llm: LLMClient = Depends(get_llm_client)) -> dict:
    result = await code_memory.index_files(llm, payload.workspace, [f.model_dump() for f in payload.files])
    return {**result, **code_memory.stats(payload.workspace)}


@router.post("/remove", summary="Remove files from Code Memory, or clear the workspace")
async def remove(payload: RemoveRequest) -> dict:
    n = code_memory.clear(payload.workspace) if payload.paths is None else code_memory.remove_files(payload.workspace, payload.paths)
    return {"removed": n, **code_memory.stats(payload.workspace)}


@router.get("/stats", summary="How much of the workspace is indexed")
async def stats(workspace: str) -> dict:
    return code_memory.stats(workspace)


@router.post("/search", summary="The code chunks closest to a request")
async def search(payload: SearchRequest, llm: LLMClient = Depends(get_llm_client)) -> list[dict]:
    emb = await llm.generate_embedding(payload.query)
    return [c.__dict__ for c in code_memory.search(emb, payload.workspace, payload.k)]
