// Shapes passed from the extension host to the webviews. Field names are camelCase on this side
// of the boundary; the API client keeps the backend's snake_case.

export type MemoryKind = 'preference' | 'decision';

export interface MemoryItem {
  id: string;
  kind: MemoryKind;
  content: string;
  rationale: string | null;
  category: string;
  scopeType: string;
  scopePath?: string | null;      // v0.4: glob for a path-scoped preference
  importance: number;
  source: string;
  createdAt: string;
}

/** A memory that was retrieved into the prompt; `cited` is true when the reply cites its id. */
export interface UsedMemory extends MemoryItem {
  cited: boolean;
  /** v0.4 F6: the scorer's breakdown for a retrieved preference (decisions are matched by meaning) */
  why?: { score: number; relevance: number; importance: number; recency: number; pinned: boolean };
}

export interface ContextSlot {
  name: string;
  tokens: number;
  content: string;
}

export interface ContextView {
  query: string;
  assembledAt: string;
  totalTokens: number;
  budget: number;
  slots: ContextSlot[];
}

export type ChatMessage =
  | { id: string; role: 'user'; text: string; timestamp: string }
  | {
      id: string; role: 'assistant'; text: string; timestamp: string; usedMemories: UsedMemory[];
      code?: { path: string; name: string; kind: string; start: number; end: number; similarity: number }[];
      overridden?: { content: string; byContent: string; scopePath: string }[];
      filePath?: string | null;
    }
  | { id: string; role: 'event'; kind: 'remembered' | 'decided' | 'forgotten'; item: MemoryItem; timestamp: string }
  | { id: string; role: 'memories'; items: MemoryItem[]; timestamp: string }
  | { id: string; role: 'context'; context: ContextView; timestamp: string }
  | { id: string; role: 'help'; timestamp: string }
  | { id: string; role: 'notice'; tone: 'info' | 'warning'; text: string; timestamp: string }
  | { id: string; role: 'error'; title: string; detail: string; retryText: string | null; offline: boolean; timestamp: string }
  | {
      id: string; role: 'check'; timestamp: string;
      title: string; ms: number; rows: CheckRow[];
      malformed: { line: number; message: string }[] | null; noRules: boolean;
    }
  | {
      id: string; role: 'conflict'; timestamp: string;
      pending: PendingMemory;
      findings: ConflictFinding[];
      resolved: null | 'replaced' | 'kept' | 'cancelled' | 'scoped';
    };

/** v0.4: a memory waiting for the developer's choice after the conflict check. */
export interface PendingMemory {
  kind: MemoryKind;
  content: string;
  rationale: string | null;
  category: string;
  ruleId?: string;          // added from the rule library: the verifier that can check it
  scopePath?: string | null; // v0.4: save as a path-scoped preference
}

/** v0.4 F2: one rule's result in a check card. */
export interface CheckRow {
  memoryId: string;
  title: string;
  tier: string;
  outcome: 'SATISFIED' | 'VIOLATED' | 'NOT_APPLICABLE' | 'ERROR';
  lines: { line: number; text: string }[];
}

export interface ConflictFinding {
  id: string;
  kind: MemoryKind;
  content: string;
  rationale: string | null;
  relation: 'conflict' | 'duplicate';
  reason: string;
  source: 'model' | 'rules';
}
