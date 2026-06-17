import { describe, expect, it } from "vitest";
import {
  BRAIN_SCHEMA_VERSION,
  BrainContractError,
  BrainOrchestrator,
  InMemoryEvidenceStore,
  createMockBrainClients,
  type BrainRequest,
  type BrainResponse
} from "../../src/lib/brains";

function mockResponse(
  request: BrainRequest,
  result: unknown,
  overrides: Partial<BrainResponse> = {}
): BrainResponse {
  const now = "2026-06-17T12:00:00.000Z";

  return {
    schemaVersion: BRAIN_SCHEMA_VERSION,
    brainId: request.brainId,
    phase: request.phase,
    status: "completed",
    summary: `Completed ${request.phase}.`,
    result,
    trace: {
      traceId: `trace-${request.envelope.runId}`,
      brainId: request.brainId,
      phase: request.phase,
      startedAt: now,
      completedAt: now,
      durationMs: 1,
      adapter: "mock"
    },
    ...overrides
  };
}

describe("BrainOrchestrator integration with mocks", () => {
  it("routes a guided phase to the configured brain and stores evidence", async () => {
    const store = new InMemoryEvidenceStore();
    const clients = createMockBrainClients({
      "market-intelligence-engine": (request) =>
        mockResponse(
          request,
          { segment: "SME services" },
          {
            evidence: [
              {
                id: "ev-market-1",
                type: "dataset",
                title: "Mock market dataset",
                source: "market-intelligence-engine",
                collectedAt: "2026-06-17T12:00:00.000Z"
              }
            ],
            assumptions: [
              {
                id: "assumption-market-1",
                statement: "Demand is stable during the academic period.",
                ownerBrain: "market-intelligence-engine",
                status: "active"
              }
            ],
            claims: [
              {
                key: "target.market",
                value: "SME services",
                sourceBrain: "market-intelligence-engine",
                phase: "market-discovery"
              }
            ]
          }
        )
    });
    const orchestrator = new BrainOrchestrator({ clients, evidenceStore: store });

    const run = await orchestrator.runPhase({
      projectId: "project-1",
      phase: "market-discovery",
      mode: "guided",
      input: { idea: "Academic consulting platform" }
    });

    expect(run.response.brainId).toBe("market-intelligence-engine");
    expect(run.envelope.mode).toBe("guided");
    expect(run.record.evidence).toHaveLength(1);
    expect(run.record.assumptions).toHaveLength(1);
    expect(await store.listClaims("project-1")).toHaveLength(1);
  });

  it("passes handoff from one brain to the next brain in automatic mode", async () => {
    let receivedHandoff: unknown;
    const clients = createMockBrainClients({
      "market-intelligence-engine": (request) =>
        mockResponse(request, { marketSize: 1000 }, {
          handoff: {
            fromBrain: "market-intelligence-engine",
            toBrain: "simuladorPRO",
            fromPhase: "market-discovery",
            toPhase: "financial-simulation",
            summary: "Market ready for financial simulation.",
            payload: { marketSize: 1000 }
          }
        }),
      simuladorPRO: (request) => {
        receivedHandoff = request.handoff?.payload;
        return mockResponse(request, { npv: 25000 });
      }
    });
    const orchestrator = new BrainOrchestrator({ clients });

    const workflow = await orchestrator.runWorkflow({
      projectId: "project-2",
      mode: "automatic",
      startPhase: "market-discovery",
      endPhase: "financial-simulation",
      initialInput: { idea: "Food delivery service" }
    });

    expect(workflow.completed).toBe(true);
    expect(workflow.runs).toHaveLength(2);
    expect(receivedHandoff).toEqual({ marketSize: 1000 });
  });

  it("detects contradictions between persisted claims and current brain output", async () => {
    const store = new InMemoryEvidenceStore();
    const clients = createMockBrainClients({
      "market-intelligence-engine": (request) =>
        mockResponse(request, { segment: "SME" }, {
          claims: [
            {
              key: "target.market",
              value: "SME",
              sourceBrain: "market-intelligence-engine",
              phase: "market-discovery"
            }
          ]
        }),
      "strategy-business-engine": (request) =>
        mockResponse(request, { segment: "Enterprise" }, {
          claims: [
            {
              key: "target.market",
              value: "Enterprise",
              sourceBrain: "strategy-business-engine",
              phase: "business-strategy"
            }
          ]
        })
    });
    const orchestrator = new BrainOrchestrator({
      clients,
      evidenceStore: store,
      idFactory: () => "fixed-id"
    });

    await orchestrator.runPhase({
      projectId: "project-3",
      phase: "market-discovery",
      input: {}
    });
    const run = await orchestrator.runPhase({
      projectId: "project-3",
      phase: "business-strategy",
      input: {}
    });

    expect(run.contradictions).toHaveLength(1);
    expect(run.warnings.user[0]?.code).toBe("BRAIN_OUTPUT_CONTRADICTION");
    expect(run.warnings.admin.some((warning) => warning.code === "MOCK_BRAIN_ADAPTER")).toBe(true);
  });

  it("rejects a response that does not match the expected brain contract", async () => {
    const clients = createMockBrainClients({
      "market-intelligence-engine": (request) =>
        ({
          ...mockResponse(request, {}),
          brainId: "simuladorPRO"
        }) as BrainResponse
    });
    const orchestrator = new BrainOrchestrator({ clients });

    await expect(
      orchestrator.runPhase({
        projectId: "project-4",
        phase: "market-discovery",
        input: {}
      })
    ).rejects.toBeInstanceOf(BrainContractError);
  });
});
