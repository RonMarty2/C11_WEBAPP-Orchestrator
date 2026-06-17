# WEBAPP Brain Orchestrator Architecture

## Purpose

WEBAPP is the orchestration layer for academic and professional project creation. It does not calculate finance, market, legal, statistical or deep domain logic. Those responsibilities live in independent brain services.

WEBAPP owns:

- UI and guided flow.
- Automatic and guided execution modes.
- Permissions, editing, approvals and visualization.
- Project persistence and evidence history.
- Brain contracts, HTTP clients and temporary mocks.
- User/admin warnings for service issues, mock usage and contradictory outputs.

Brain services own:

- Domain calculations and analysis.
- Method-specific reasoning.
- Traceable domain evidence and assumptions.
- Structured outputs that comply with the shared `BrainResponse` contract.

## Initial Brains

| Phase | Brain |
| --- | --- |
| `market-discovery` | `market-intelligence-engine` |
| `financial-simulation` | `simuladorPRO` |
| `academic-methodology` | `academic-methodology-engine` |
| `business-strategy` | `strategy-business-engine` |
| `operations-feasibility` | `operations-feasibility-engine` |
| `legal-regulatory` | `legal-regulatory-engine-bo` |
| `organization-hr` | `organization-hr-engine` |
| `brand-marketing` | `brand-marketing-engine` |
| `academic-document` | `academic-document-engine` |
| `defense-qa` | `defense-qa-engine` |

The source of truth is `src/lib/brains/phaseMap`.

## Runtime Flow

1. WEBAPP receives a guided or automatic project action from the UI.
2. `BrainOrchestrator` builds a `ProjectEnvelope` with project metadata, mode, permissions, approvals, input, history and previous handoff.
3. The phase map resolves the target brain.
4. The configured `BrainClient` calls the external service or a clearly marked mock adapter.
5. WEBAPP validates the returned `BrainResponse`.
6. WEBAPP stores `result`, `trace`, `evidence`, `assumptions`, `claims`, `warnings`, `contradictions` and `handoff`.
7. WEBAPP passes the handoff to the next phase in automatic mode, or surfaces the next action in guided mode.
8. WEBAPP displays user/admin warnings without inventing domain conclusions.

## Contract

The shared contract lives in `src/lib/brains/contracts`.

Required response fields:

- `schemaVersion`
- `brainId`
- `phase`
- `status`
- `result`
- `trace`

Recommended response fields:

- `summary`
- `evidence`
- `assumptions`
- `claims`
- `handoff`
- `warnings`
- `adminWarnings`
- `requiresApproval`

`claims` are intentionally generic key/value facts. WEBAPP only compares claims with the same key and different normalized values to detect contradictions. It does not decide which brain is correct.

## Clients

HTTP clients live in `src/lib/brains/clients`.

Each brain can be configured with:

- `baseUrl`
- `endpoint` (default: `/run`)
- `timeoutMs`
- static or async headers

`createBrainHttpClientsFromEnv` also maps the initial brains to one URL variable per service:

- `MARKET_INTELLIGENCE_ENGINE_URL`
- `SIMULADOR_PRO_URL`
- `ACADEMIC_METHODOLOGY_ENGINE_URL`
- `STRATEGY_BUSINESS_ENGINE_URL`
- `OPERATIONS_FEASIBILITY_ENGINE_URL`
- `LEGAL_REGULATORY_ENGINE_BO_URL`
- `ORGANIZATION_HR_ENGINE_URL`
- `BRAND_MARKETING_ENGINE_URL`
- `ACADEMIC_DOCUMENT_ENGINE_URL`
- `DEFENSE_QA_ENGINE_URL`

Example:

```ts
import { createBrainHttpClients } from "./src/lib/brains";

const clients = createBrainHttpClients({
  "market-intelligence-engine": {
    baseUrl: process.env.MARKET_INTELLIGENCE_URL!,
    endpoint: "/run",
    headers: async () => ({ authorization: `Bearer ${process.env.BRAIN_TOKEN}` })
  },
  simuladorPRO: {
    baseUrl: process.env.SIMULADOR_PRO_URL!
  }
});
```

## Temporary Mocks

Mocks live in `src/lib/brains/mockAdapters`.

They are allowed only as temporary adapters while independent services are unavailable. Mock responses include:

- `trace.adapter = "mock"`
- `MOCK_BRAIN_ADAPTER` admin warning
- mock evidence and assumptions

This makes mock usage visible to admins and prevents it from being mistaken for production domain output.

## Evidence Store

The store abstraction lives in `src/lib/brains/evidenceStore`.

`InMemoryEvidenceStore` is for tests and local development. Production WEBAPP should provide a database-backed implementation with the same interface.

The store persists:

- domain result
- trace
- evidence
- assumptions
- claims
- handoff
- warnings
- contradictions

## Guided vs Automatic

Guided mode runs one phase and returns the next suggested phase plus warnings. The UI can ask for approval, edits or additional input.

Automatic mode can run a phase range. It stops when a brain returns `needs_input`, `blocked` or `failed`. It can also stop on `requiresApproval` when `stopOnRequiresApproval` is enabled.

## Non-Goals

WEBAPP must not:

- Calculate finance.
- Calculate market sizing.
- Duplicate statistical analysis.
- Invent legal logic.
- Embed deep domain logic from any brain.

WEBAPP may:

- Validate transport and schema contracts.
- Persist and visualize brain outputs.
- Compare structured claims for contradictions.
- Control approvals and permissions.
- Coordinate handoff between services.
