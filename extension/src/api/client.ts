import * as vscode from 'vscode';

function getBaseUrl(): string {
  return vscode.workspace.getConfiguration('codiemind').get<string>('backendUrl', 'http://localhost:8000');
}

export function backendUrl(): string {
  return getBaseUrl();
}

/** status 0 means the backend could not be reached at all. */
export class BackendError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail);
    this.name = 'BackendError';
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const url = `${getBaseUrl()}${path}`;
  const options: RequestInit = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }

  let resp: Response;
  try {
    resp = await fetch(url, options);
  } catch {
    throw new BackendError(0, `Cannot reach the CodieMind backend at ${getBaseUrl()}`);
  }
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const err = await resp.json() as { detail?: string };
      if (err.detail) { detail = err.detail; }
    } catch { /* use default */ }
    throw new BackendError(resp.status, detail);
  }
  return resp.json() as Promise<T>;
}

// --- Response types matching backend Pydantic schemas ---

export interface RememberResponse {
  id: string;
  content: string;
  category: string;
  scope_type: string;
  importance: number;
  created_at: string;
}

export interface DecideResponse {
  id: string;
  content: string;
  rationale: string;
  scope_type: string;
  importance: number;
  created_at: string;
}

export interface ForgetResponse {
  deleted: boolean;
  kind: string;
}

export interface PreferenceItem {
  id: string;
  content: string;
  category: string;
  scope_type: string;
  scope_path?: string | null;
  importance: number;
  source: string;
  created_at: string;
}

export interface DecisionItem {
  id: string;
  content: string;
  rationale: string;
  scope_type: string;
  importance: number;
  created_at: string;
}

export interface ListMemoriesResponse {
  preferences: PreferenceItem[];
  decisions: DecisionItem[];
}

export interface SlotBreakdown {
  name: string;
  tokens: number;
  content: string;
}

export interface PromptBreakdown {
  assembled_at: string;
  user_query: string;
  slots: SlotBreakdown[];
  total_tokens: number;
  budget: number;
}

export interface ChatResponse {
  text: string;
  applied_preference_ids: string[];
  applied_decision_ids: string[];
  prompt_breakdown: PromptBreakdown;
  retrieval?: RetrievalScore[];
  code_chunks?: CodeChunkRef[];
  overridden?: { id: string; content: string; by_id: string; by_content: string; scope_path: string }[];
}

/** v0.4 Code Memory: a chunk of project code placed in prompt slot 4. */
export interface CodeChunkRef { id: string; path: string; name: string; kind: string; start: number; end: number; similarity: number }

export interface CodeFile { path: string; language: string; chunks: { name: string; kind: string; start: number; end: number; text: string }[] }

export async function codeIndex(workspace: string, files: CodeFile[]): Promise<{ added: number; kept: number; removed: number; chunks: number; files: number; chunks_total?: number }> {
  return request('POST', '/code/index', { workspace, files });
}
export async function codeRemove(workspace: string, paths: string[] | null): Promise<{ removed: number; chunks: number; files: number }> {
  return request('POST', '/code/remove', { workspace, paths });
}
export async function codeStats(workspace: string): Promise<{ chunks: number; files: number }> {
  return request('GET', `/code/stats?workspace=${encodeURIComponent(workspace)}`);
}

/** v0.4 F6: why a preference was chosen; score = 0.5 relevance + 0.3 importance + 0.2 recency. */
export interface RetrievalScore {
  id: string;
  score: number;
  relevance: number;
  importance: number;
  recency: number;
  pinned: boolean;
}

export interface HealthResponse {
  status: string;
  chat_model: string;
  embedding_model: string;
}

// --- API methods ---

export async function remember(req: {
  content: string;
  category?: string;
  scope_type?: string;
  scope_path?: string | null;
  importance?: number;
  source?: string;
}): Promise<RememberResponse> {
  return request<RememberResponse>('POST', '/memory/remember', req);
}

export async function decide(req: {
  content: string;
  rationale: string;
  scope_type?: string;
  importance?: number;
}): Promise<DecideResponse> {
  return request<DecideResponse>('POST', '/memory/decide', req);
}

export interface CheckFinding {
  id: string;
  kind: 'preference' | 'decision';
  content: string;
  rationale: string | null;
  relation: 'conflict' | 'duplicate';
  reason: string;
  similarity: number | null;
  source: 'model' | 'rules';
}

export interface CheckResponse {
  findings: CheckFinding[];
  checked: number;
  model_used: boolean;
}

/** v0.4: conflict and duplicate check before storing a memory (read-only on the backend). */
export async function checkMemory(req: {
  content: string;
  kind: 'preference' | 'decision';
  rationale?: string;
  use_model?: boolean;
}): Promise<CheckResponse> {
  return request<CheckResponse>('POST', '/memory/check', req);
}

export interface ConflictScan {
  pairs: { a_id: string; a_content: string; b_id: string; b_content: string; relation: 'conflict' | 'duplicate'; reason: string }[];
  memories: number;
}

/** v0.4 F5: unresolved conflicts among stored memories (rule check, no model). */
export async function scanConflicts(): Promise<ConflictScan> {
  return request<ConflictScan>('GET', '/memory/conflicts');
}

export async function forget(id: string): Promise<ForgetResponse> {
  return request<ForgetResponse>('DELETE', `/memory/forget/${id}`);
}

export async function listMemories(scope: string = 'all'): Promise<ListMemoriesResponse> {
  return request<ListMemoriesResponse>('GET', `/memory/list?scope=${encodeURIComponent(scope)}`);
}

export async function chat(req: {
  query: string;
  file_path?: string;
  session_id?: string;
  pinned_preference_ids?: string[];
  code_workspace?: string;
}): Promise<ChatResponse> {
  return request<ChatResponse>('POST', '/chat', req);
}

export async function getLastContext(): Promise<PromptBreakdown> {
  return request<PromptBreakdown>('GET', '/context/last');
}

export async function health(): Promise<HealthResponse> {
  return request<HealthResponse>('GET', '/health');
}
