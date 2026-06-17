import {
  BRAIN_SCHEMA_VERSION,
  type ApprovalState,
  type BrainClient,
  type BrainHandoff,
  type BrainId,
  type BrainRequest,
  type BrainResponse,
  type BrainWarning,
  detectContradictions,
  extractClaims,
  type OrchestrationMode,
  type PhaseHandoffSummary,
  type ProjectActor,
  type ProjectEnvelope,
  type ProjectPhase,
  type SemanticClaim,
  validateBrainResponse
} from "../contracts";
import {
  type BrainRunRecord,
  type EvidenceStore,
  InMemoryEvidenceStore
} from "../evidenceStore";
import {
  DEFAULT_PHASE_MAP,
  type PhaseMap,
  getNextPhase,
  getPhaseDefinition,
  getPreviousPhase,
  orderedPhases
} from "../phaseMap";

export interface BrainOrchestratorOptions {
  clients: Partial<Record<BrainId, BrainClient>>;
  evidenceStore?: EvidenceStore;
  phaseMap?: PhaseMap;
  clock?: () => Date;
  idFactory?: () => string;
}

export interface RunPhaseInput<TInput = unknown> {
  projectId: string;
  phase: ProjectPhase;
  input: TInput;
  mode?: OrchestrationMode;
  tenantId?: string;
  actor?: ProjectActor;
  locale?: string;
  projectType?: "academic" | "professional" | "hybrid" | string;
  permissions?: Record<string, boolean>;
  approvals?: ApprovalState[];
  metadata?: Record<string, unknown>;
  handoff?: BrainHandoff;
}

export interface RunWorkflowInput<TInput = unknown> extends Omit<RunPhaseInput<TInput>, "phase" | "input"> {
  mode: OrchestrationMode;
  startPhase?: ProjectPhase;
  endPhase?: ProjectPhase;
  phases?: ProjectPhase[];
  initialInput?: TInput;
  inputByPhase?: Partial<Record<ProjectPhase, unknown>>;
  stopOnRequiresApproval?: boolean;
}

export interface OrchestratorWarnings {
  user: BrainWarning[];
  admin: BrainWarning[];
}

export interface RunPhaseResult<TResult = unknown> {
  envelope: ProjectEnvelope;
  response: BrainResponse<TResult>;
  record: BrainRunRecord<TResult>;
  nextPhase?: ProjectPhase;
  contradictions: ReturnType<typeof detectContradictions>;
  warnings: OrchestratorWarnings;
}

export interface RunWorkflowResult {
  runs: RunPhaseResult[];
  completed: boolean;
  stoppedReason?: string;
}

export class BrainOrchestratorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrainOrchestratorError";
  }
}

export class BrainOrchestrator {
  private readonly clients: Partial<Record<BrainId, BrainClient>>;
  private readonly evidenceStore: EvidenceStore;
  private readonly phaseMap: PhaseMap;
  private readonly clock: () => Date;
  private readonly idFactory: () => string;

  constructor(options: BrainOrchestratorOptions) {
    this.clients = options.clients;
    this.evidenceStore = options.evidenceStore ?? new InMemoryEvidenceStore();
    this.phaseMap = options.phaseMap ?? DEFAULT_PHASE_MAP;
    this.clock = options.clock ?? (() => new Date());
    this.idFactory = options.idFactory ?? defaultIdFactory;
  }

  async runPhase<TInput = unknown, TResult = unknown>(
    input: RunPhaseInput<TInput>
  ): Promise<RunPhaseResult<TResult>> {
    const phaseDefinition = getPhaseDefinition(input.phase, this.phaseMap);
    const client = this.clients[phaseDefinition.brainId];

    if (!client) {
      throw new BrainOrchestratorError(`No client configured for brain ${phaseDefinition.brainId}.`);
    }

    const previousRecords = await this.evidenceStore.listByProject(input.projectId);
    const previousHandoff = input.handoff ?? (await this.findPreviousHandoff(input.projectId, input.phase));
    const envelope = this.buildEnvelope(input, previousRecords, previousHandoff);
    const request: BrainRequest<TInput> = {
      brainId: phaseDefinition.brainId,
      phase: input.phase,
      envelope,
      handoff: previousHandoff
    };

    const rawResponse = await client.run<TInput, TResult>(request);
    const response = validateBrainResponse<TResult>(rawResponse, phaseDefinition.brainId, input.phase);
    const claims = this.normalizeClaims(response);
    const contradictions = [
      ...(response.contradictions ?? []),
      ...detectContradictions(await this.evidenceStore.listClaims(input.projectId), claims, this.idFactory)
    ];
    const nextPhase = response.nextSuggestedPhase ?? getNextPhase(input.phase, this.phaseMap);
    const handoff = response.handoff ?? this.buildDefaultHandoff(response, claims, nextPhase);
    const warningBundle = this.buildWarningBundle(response, contradictions);
    const enrichedResponse: BrainResponse<TResult> = {
      ...response,
      claims,
      contradictions,
      handoff,
      warnings: warningBundle.responseWarnings,
      adminWarnings: warningBundle.responseAdminWarnings
    };
    const record: BrainRunRecord<TResult> = {
      id: this.idFactory(),
      projectId: input.projectId,
      runId: envelope.runId,
      mode: envelope.mode,
      phase: input.phase,
      brainId: phaseDefinition.brainId,
      status: enrichedResponse.status,
      summary: enrichedResponse.summary,
      result: enrichedResponse.result,
      trace: enrichedResponse.trace,
      evidence: enrichedResponse.evidence ?? [],
      assumptions: enrichedResponse.assumptions ?? [],
      warnings: enrichedResponse.warnings ?? [],
      adminWarnings: enrichedResponse.adminWarnings ?? [],
      contradictions,
      claims,
      handoff,
      createdAt: envelope.createdAt
    };

    await this.evidenceStore.save(record);

    return {
      envelope,
      response: enrichedResponse,
      record,
      nextPhase,
      contradictions,
      warnings: splitWarnings(record.warnings, record.adminWarnings)
    };
  }

  async runWorkflow<TInput = unknown>(input: RunWorkflowInput<TInput>): Promise<RunWorkflowResult> {
    const phases = input.phases ?? orderedPhases(input.startPhase, input.endPhase);
    const phasesToRun = input.mode === "guided" ? phases.slice(0, 1) : phases;
    const runs: RunPhaseResult[] = [];

    for (const phase of phasesToRun) {
      const phaseInput =
        phase === phasesToRun[0] ? input.initialInput : input.inputByPhase?.[phase] ?? {};
      const run = await this.runPhase({
        ...input,
        phase,
        input: phaseInput,
        mode: input.mode
      });
      runs.push(run);

      if (run.response.status !== "completed") {
        return {
          runs,
          completed: false,
          stoppedReason: `Phase ${phase} stopped with status ${run.response.status}.`
        };
      }

      const stopOnApproval = input.stopOnRequiresApproval ?? input.mode === "guided";
      if (run.response.requiresApproval && stopOnApproval) {
        return {
          runs,
          completed: false,
          stoppedReason: `Phase ${phase} requires approval before continuing.`
        };
      }
    }

    return {
      runs,
      completed: runs.length === phasesToRun.length
    };
  }

  getStore(): EvidenceStore {
    return this.evidenceStore;
  }

  private buildEnvelope<TInput>(
    input: RunPhaseInput<TInput>,
    previousRecords: BrainRunRecord[],
    previousHandoff?: BrainHandoff
  ): ProjectEnvelope<TInput> {
    const now = this.clock().toISOString();
    return {
      schemaVersion: BRAIN_SCHEMA_VERSION,
      projectId: input.projectId,
      runId: this.idFactory(),
      phase: input.phase,
      mode: input.mode ?? "guided",
      tenantId: input.tenantId,
      actor: input.actor,
      locale: input.locale,
      projectType: input.projectType,
      createdAt: now,
      updatedAt: now,
      input: input.input,
      previousHandoff,
      history: previousRecords.map(toHandoffSummary),
      permissions: input.permissions,
      approvals: input.approvals,
      metadata: input.metadata
    };
  }

  private async findPreviousHandoff(projectId: string, phase: ProjectPhase): Promise<BrainHandoff | undefined> {
    const previousPhase = getPreviousPhase(phase);

    if (!previousPhase) {
      return undefined;
    }

    return (await this.evidenceStore.findLatestByPhase(projectId, previousPhase))?.handoff;
  }

  private normalizeClaims(response: BrainResponse): SemanticClaim[] {
    return extractClaims(response).map((claim) => ({
      ...claim,
      sourceBrain: claim.sourceBrain ?? response.brainId,
      phase: claim.phase ?? response.phase
    }));
  }

  private buildDefaultHandoff<TResult>(
    response: BrainResponse<TResult>,
    claims: SemanticClaim[],
    nextPhase?: ProjectPhase
  ): BrainHandoff {
    const toBrain = nextPhase ? this.phaseMap[nextPhase]?.brainId : undefined;
    return {
      fromBrain: response.brainId,
      toBrain,
      fromPhase: response.phase,
      toPhase: nextPhase,
      summary: response.summary ?? `Completed ${response.phase}.`,
      payload: {
        status: response.status,
        result: response.result,
        evidenceIds: response.evidence?.map((item) => item.id) ?? [],
        assumptionIds: response.assumptions?.map((item) => item.id) ?? []
      },
      claims
    };
  }

  private buildWarningBundle(
    response: BrainResponse,
    contradictions: ReturnType<typeof detectContradictions>
  ): {
    responseWarnings: BrainWarning[];
    responseAdminWarnings: BrainWarning[];
  } {
    const responseWarnings = [...(response.warnings ?? [])];
    const responseAdminWarnings = [...(response.adminWarnings ?? [])];

    for (const contradiction of contradictions) {
      const warning: BrainWarning = {
        code: "BRAIN_OUTPUT_CONTRADICTION",
        message: contradiction.message,
        severity: contradiction.severity,
        audience: "both",
        phase: contradiction.current.phase,
        brainId: contradiction.current.sourceBrain,
        metadata: {
          contradictionId: contradiction.id,
          key: contradiction.key
        }
      };
      responseWarnings.push(warning);
      responseAdminWarnings.push(warning);
    }

    if (response.trace.adapter === "mock") {
      const alreadyMarked = [...responseWarnings, ...responseAdminWarnings].some(
        (warning) => warning.code === "MOCK_BRAIN_ADAPTER"
      );

      if (!alreadyMarked) {
        responseAdminWarnings.push({
          code: "MOCK_BRAIN_ADAPTER",
          message: `${response.brainId} is using a temporary mock adapter.`,
          severity: "info",
          audience: "admin",
          phase: response.phase,
          brainId: response.brainId
        });
      }
    }

    return {
      responseWarnings,
      responseAdminWarnings
    };
  }
}

function toHandoffSummary(record: BrainRunRecord): PhaseHandoffSummary {
  return {
    phase: record.phase,
    brainId: record.brainId,
    runId: record.runId,
    status: record.status,
    summary: record.summary,
    createdAt: record.createdAt
  };
}

function splitWarnings(warnings: BrainWarning[], adminWarnings: BrainWarning[]): OrchestratorWarnings {
  const combined = [...warnings, ...adminWarnings];
  return {
    user: combined.filter((warning) => warning.audience === "user" || warning.audience === "both"),
    admin: combined.filter((warning) => warning.audience === "admin" || warning.audience === "both")
  };
}

function defaultIdFactory(): string {
  const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  return randomUUID ? randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
