import {
  type BrainId,
  PROJECT_PHASES,
  type ProjectPhase
} from "../contracts";

export interface PhaseDefinition {
  phase: ProjectPhase;
  brainId: BrainId;
  label: string;
  description: string;
  nextPhase?: ProjectPhase;
  requiresApproval?: boolean;
}

export type PhaseMap = Record<ProjectPhase, PhaseDefinition>;

export const DEFAULT_PHASE_MAP: PhaseMap = {
  "market-discovery": {
    phase: "market-discovery",
    brainId: "market-intelligence-engine",
    label: "Market discovery",
    description: "Delegates market sizing, demand signals, competitors and customer evidence.",
    nextPhase: "financial-simulation"
  },
  "financial-simulation": {
    phase: "financial-simulation",
    brainId: "simuladorPRO",
    label: "Financial simulation",
    description: "Delegates financial projections, sensitivity analysis and scenario outputs.",
    nextPhase: "academic-methodology"
  },
  "academic-methodology": {
    phase: "academic-methodology",
    brainId: "academic-methodology-engine",
    label: "Academic methodology",
    description: "Delegates research design, variables, instruments and methodological fit.",
    nextPhase: "business-strategy"
  },
  "business-strategy": {
    phase: "business-strategy",
    brainId: "strategy-business-engine",
    label: "Business strategy",
    description: "Delegates strategic diagnosis, positioning and strategic choices.",
    nextPhase: "operations-feasibility"
  },
  "operations-feasibility": {
    phase: "operations-feasibility",
    brainId: "operations-feasibility-engine",
    label: "Operations feasibility",
    description: "Delegates operational capacity, process feasibility and implementation constraints.",
    nextPhase: "legal-regulatory"
  },
  "legal-regulatory": {
    phase: "legal-regulatory",
    brainId: "legal-regulatory-engine-bo",
    label: "Legal and regulatory",
    description: "Delegates Bolivian legal and regulatory analysis to the legal service.",
    nextPhase: "organization-hr",
    requiresApproval: true
  },
  "organization-hr": {
    phase: "organization-hr",
    brainId: "organization-hr-engine",
    label: "Organization and HR",
    description: "Delegates organizational structure, roles, staffing and HR policy outputs.",
    nextPhase: "brand-marketing"
  },
  "brand-marketing": {
    phase: "brand-marketing",
    brainId: "brand-marketing-engine",
    label: "Brand and marketing",
    description: "Delegates brand strategy, marketing mix and go-to-market artifacts.",
    nextPhase: "academic-document"
  },
  "academic-document": {
    phase: "academic-document",
    brainId: "academic-document-engine",
    label: "Academic document",
    description: "Delegates academic document structure, citations and final writing blocks.",
    nextPhase: "defense-qa",
    requiresApproval: true
  },
  "defense-qa": {
    phase: "defense-qa",
    brainId: "defense-qa-engine",
    label: "Defense Q&A",
    description: "Delegates defense questions, objections, answers and rehearsal guidance.",
    requiresApproval: true
  }
};

export function getPhaseDefinition(phase: ProjectPhase, phaseMap: PhaseMap = DEFAULT_PHASE_MAP): PhaseDefinition {
  return phaseMap[phase];
}

export function getNextPhase(phase: ProjectPhase, phaseMap: PhaseMap = DEFAULT_PHASE_MAP): ProjectPhase | undefined {
  return phaseMap[phase]?.nextPhase;
}

export function getPreviousPhase(phase: ProjectPhase): ProjectPhase | undefined {
  const index = PROJECT_PHASES.indexOf(phase);
  return index > 0 ? PROJECT_PHASES[index - 1] : undefined;
}

export function orderedPhases(startPhase?: ProjectPhase, endPhase?: ProjectPhase): ProjectPhase[] {
  const startIndex = startPhase ? PROJECT_PHASES.indexOf(startPhase) : 0;
  const endIndex = endPhase ? PROJECT_PHASES.indexOf(endPhase) : PROJECT_PHASES.length - 1;

  if (startIndex < 0 || endIndex < 0 || startIndex > endIndex) {
    throw new Error("Invalid phase range.");
  }

  return PROJECT_PHASES.slice(startIndex, endIndex + 1);
}

export function assertPhaseMapComplete(phaseMap: PhaseMap = DEFAULT_PHASE_MAP): void {
  for (const phase of PROJECT_PHASES) {
    if (!phaseMap[phase]) {
      throw new Error(`Phase map is missing phase ${phase}.`);
    }
  }
}
