export const BRAIN_SCHEMA_VERSION = "1.0" as const;

export const BRAIN_IDS = [
  "market-intelligence-engine",
  "simuladorPRO",
  "academic-methodology-engine",
  "strategy-business-engine",
  "operations-feasibility-engine",
  "legal-regulatory-engine-bo",
  "organization-hr-engine",
  "brand-marketing-engine",
  "academic-document-engine",
  "defense-qa-engine"
] as const;

export type BrainId = (typeof BRAIN_IDS)[number];

export const PROJECT_PHASES = [
  "market-discovery",
  "financial-simulation",
  "academic-methodology",
  "business-strategy",
  "operations-feasibility",
  "legal-regulatory",
  "organization-hr",
  "brand-marketing",
  "academic-document",
  "defense-qa"
] as const;

export type ProjectPhase = (typeof PROJECT_PHASES)[number];

export type OrchestrationMode = "guided" | "automatic";

export type BrainResponseStatus = "completed" | "needs_input" | "blocked" | "failed";

export type WarningSeverity = "info" | "warning" | "critical";

export type WarningAudience = "user" | "admin" | "both";

export interface ProjectActor {
  userId: string;
  role?: string;
  permissions?: string[];
}

export interface ApprovalState {
  phase: ProjectPhase;
  approvedBy?: string;
  approvedAt?: string;
  status: "pending" | "approved" | "rejected";
  notes?: string;
}

export interface PhaseHandoffSummary {
  phase: ProjectPhase;
  brainId: BrainId;
  runId: string;
  status: BrainResponseStatus;
  summary?: string;
  createdAt: string;
}

export interface ProjectEnvelope<TInput = unknown> {
  schemaVersion: typeof BRAIN_SCHEMA_VERSION;
  projectId: string;
  runId: string;
  phase: ProjectPhase;
  mode: OrchestrationMode;
  tenantId?: string;
  actor?: ProjectActor;
  locale?: string;
  projectType?: "academic" | "professional" | "hybrid" | string;
  createdAt: string;
  updatedAt: string;
  input: TInput;
  previousHandoff?: BrainHandoff;
  history: PhaseHandoffSummary[];
  permissions?: Record<string, boolean>;
  approvals?: ApprovalState[];
  metadata?: Record<string, unknown>;
}

export interface EvidenceItem {
  id: string;
  type: "document" | "dataset" | "url" | "user-input" | "external-service" | "computed-artifact";
  title: string;
  source: string;
  uri?: string;
  checksum?: string;
  collectedAt: string;
  metadata?: Record<string, unknown>;
}

export interface Assumption {
  id: string;
  statement: string;
  confidence?: number;
  ownerBrain?: BrainId;
  expiresAt?: string;
  status?: "active" | "confirmed" | "rejected";
  metadata?: Record<string, unknown>;
}

export interface SemanticClaim {
  key: string;
  value: unknown;
  sourceBrain: BrainId;
  phase: ProjectPhase;
  confidence?: number;
  evidenceIds?: string[];
  metadata?: Record<string, unknown>;
}

export interface Contradiction {
  id: string;
  key: string;
  previous: SemanticClaim;
  current: SemanticClaim;
  message: string;
  severity: "warning" | "critical";
}

export interface BrainTrace {
  traceId: string;
  brainId: BrainId;
  phase: ProjectPhase;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  adapter: "http" | "mock";
  serviceVersion?: string;
  requestId?: string;
  logs?: string[];
}

export interface BrainWarning {
  code: string;
  message: string;
  severity: WarningSeverity;
  audience: WarningAudience;
  phase?: ProjectPhase;
  brainId?: BrainId;
  metadata?: Record<string, unknown>;
}

export interface BrainHandoff {
  fromBrain: BrainId;
  toBrain?: BrainId;
  fromPhase: ProjectPhase;
  toPhase?: ProjectPhase;
  summary: string;
  payload?: unknown;
  requiredInputs?: string[];
  claims?: SemanticClaim[];
}

export interface BrainRequest<TInput = unknown> {
  brainId: BrainId;
  phase: ProjectPhase;
  envelope: ProjectEnvelope<TInput>;
  handoff?: BrainHandoff;
}

export interface BrainResponse<TResult = unknown> {
  schemaVersion: typeof BRAIN_SCHEMA_VERSION;
  brainId: BrainId;
  phase: ProjectPhase;
  status: BrainResponseStatus;
  result: TResult;
  summary?: string;
  evidence?: EvidenceItem[];
  assumptions?: Assumption[];
  trace: BrainTrace;
  warnings?: BrainWarning[];
  adminWarnings?: BrainWarning[];
  handoff?: BrainHandoff;
  claims?: SemanticClaim[];
  requiresApproval?: boolean;
  nextSuggestedPhase?: ProjectPhase;
  contradictions?: Contradiction[];
  metadata?: Record<string, unknown>;
}

export interface BrainClient {
  brainId: BrainId;
  run<TInput = unknown, TResult = unknown>(
    request: BrainRequest<TInput>
  ): Promise<BrainResponse<TResult>>;
}

export class BrainContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrainContractError";
  }
}

export function isBrainId(value: unknown): value is BrainId {
  return typeof value === "string" && BRAIN_IDS.includes(value as BrainId);
}

export function isProjectPhase(value: unknown): value is ProjectPhase {
  return typeof value === "string" && PROJECT_PHASES.includes(value as ProjectPhase);
}

export function validateBrainResponse<TResult = unknown>(
  response: unknown,
  expectedBrainId: BrainId,
  expectedPhase: ProjectPhase
): BrainResponse<TResult> {
  if (!isRecord(response)) {
    throw new BrainContractError("Brain response must be an object.");
  }

  if (response.schemaVersion !== BRAIN_SCHEMA_VERSION) {
    throw new BrainContractError(`Brain response schemaVersion must be ${BRAIN_SCHEMA_VERSION}.`);
  }

  if (response.brainId !== expectedBrainId) {
    throw new BrainContractError(
      `Brain response brainId mismatch: expected ${expectedBrainId}, received ${String(response.brainId)}.`
    );
  }

  if (response.phase !== expectedPhase) {
    throw new BrainContractError(
      `Brain response phase mismatch: expected ${expectedPhase}, received ${String(response.phase)}.`
    );
  }

  if (!["completed", "needs_input", "blocked", "failed"].includes(String(response.status))) {
    throw new BrainContractError("Brain response status is invalid.");
  }

  if (!("result" in response)) {
    throw new BrainContractError("Brain response must include result.");
  }

  if (!isRecord(response.trace)) {
    throw new BrainContractError("Brain response must include trace.");
  }

  validateTrace(response.trace, expectedBrainId, expectedPhase);
  validateWarnings(response.warnings, "warnings");
  validateWarnings(response.adminWarnings, "adminWarnings");
  validateClaims(response.claims, "claims");

  return response as unknown as BrainResponse<TResult>;
}

export function extractClaims(response: BrainResponse): SemanticClaim[] {
  const directClaims = response.claims ?? [];
  const handoffClaims = response.handoff?.claims ?? [];
  return [...directClaims, ...handoffClaims];
}

export function detectContradictions(
  previousClaims: SemanticClaim[],
  currentClaims: SemanticClaim[],
  idFactory: () => string = defaultIdFactory
): Contradiction[] {
  const contradictions: Contradiction[] = [];

  for (const current of currentClaims) {
    const normalizedCurrent = normalizeClaimValue(current.value);
    const previous = [...previousClaims]
      .reverse()
      .find((claim) => claim.key === current.key && normalizeClaimValue(claim.value) !== normalizedCurrent);

    if (!previous) {
      continue;
    }

    contradictions.push({
      id: idFactory(),
      key: current.key,
      previous,
      current,
      message: `Claim ${current.key} conflicts between ${previous.sourceBrain} and ${current.sourceBrain}.`,
      severity: "warning"
    });
  }

  return contradictions;
}

export function normalizeClaimValue(value: unknown): string {
  if (typeof value === "string") {
    return value.trim().toLowerCase();
  }

  return stableStringify(value);
}

function validateTrace(trace: Record<string, unknown>, expectedBrainId: BrainId, expectedPhase: ProjectPhase): void {
  if (trace.brainId !== expectedBrainId) {
    throw new BrainContractError("Brain trace brainId must match response brainId.");
  }

  if (trace.phase !== expectedPhase) {
    throw new BrainContractError("Brain trace phase must match response phase.");
  }

  if (typeof trace.traceId !== "string" || trace.traceId.length === 0) {
    throw new BrainContractError("Brain trace must include traceId.");
  }

  if (trace.adapter !== "http" && trace.adapter !== "mock") {
    throw new BrainContractError("Brain trace adapter must be http or mock.");
  }
}

function validateWarnings(value: unknown, fieldName: string): void {
  if (value === undefined) {
    return;
  }

  if (!Array.isArray(value)) {
    throw new BrainContractError(`Brain response ${fieldName} must be an array.`);
  }

  for (const warning of value) {
    if (!isRecord(warning) || typeof warning.code !== "string" || typeof warning.message !== "string") {
      throw new BrainContractError(`Brain response ${fieldName} contains an invalid warning.`);
    }
  }
}

function validateClaims(value: unknown, fieldName: string): void {
  if (value === undefined) {
    return;
  }

  if (!Array.isArray(value)) {
    throw new BrainContractError(`Brain response ${fieldName} must be an array.`);
  }

  for (const claim of value) {
    if (
      !isRecord(claim) ||
      typeof claim.key !== "string" ||
      !isBrainId(claim.sourceBrain) ||
      !isProjectPhase(claim.phase)
    ) {
      throw new BrainContractError(`Brain response ${fieldName} contains an invalid claim.`);
    }
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
    left.localeCompare(right)
  );
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultIdFactory(): string {
  return `contradiction-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
