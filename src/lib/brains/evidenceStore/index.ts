import type {
  Assumption,
  BrainHandoff,
  BrainId,
  BrainResponseStatus,
  BrainTrace,
  BrainWarning,
  Contradiction,
  EvidenceItem,
  OrchestrationMode,
  ProjectPhase,
  SemanticClaim
} from "../contracts";

export interface BrainRunRecord<TResult = unknown> {
  id: string;
  projectId: string;
  runId: string;
  mode: OrchestrationMode;
  phase: ProjectPhase;
  brainId: BrainId;
  status: BrainResponseStatus;
  summary?: string;
  result: TResult;
  trace: BrainTrace;
  evidence: EvidenceItem[];
  assumptions: Assumption[];
  warnings: BrainWarning[];
  adminWarnings: BrainWarning[];
  contradictions: Contradiction[];
  claims: SemanticClaim[];
  handoff?: BrainHandoff;
  createdAt: string;
}

export interface EvidenceStore {
  save<TResult = unknown>(record: BrainRunRecord<TResult>): Promise<void>;
  listByProject(projectId: string): Promise<BrainRunRecord[]>;
  findLatestByPhase(projectId: string, phase: ProjectPhase): Promise<BrainRunRecord | undefined>;
  listClaims(projectId: string): Promise<SemanticClaim[]>;
  listWarnings(projectId: string): Promise<BrainWarning[]>;
}

export class InMemoryEvidenceStore implements EvidenceStore {
  private readonly records: BrainRunRecord[] = [];

  async save<TResult = unknown>(record: BrainRunRecord<TResult>): Promise<void> {
    this.records.push(clone(record) as BrainRunRecord);
  }

  async listByProject(projectId: string): Promise<BrainRunRecord[]> {
    return clone(this.records.filter((record) => record.projectId === projectId));
  }

  async findLatestByPhase(projectId: string, phase: ProjectPhase): Promise<BrainRunRecord | undefined> {
    const match = [...this.records]
      .reverse()
      .find((record) => record.projectId === projectId && record.phase === phase);

    return match ? clone(match) : undefined;
  }

  async listClaims(projectId: string): Promise<SemanticClaim[]> {
    return clone(
      this.records
        .filter((record) => record.projectId === projectId)
        .flatMap((record) => record.claims)
    );
  }

  async listWarnings(projectId: string): Promise<BrainWarning[]> {
    return clone(
      this.records
        .filter((record) => record.projectId === projectId)
        .flatMap((record) => [...record.warnings, ...record.adminWarnings])
    );
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
