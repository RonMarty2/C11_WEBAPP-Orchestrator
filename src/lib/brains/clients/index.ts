import {
  type BrainClient,
  BrainContractError,
  type BrainId,
  BRAIN_IDS,
  type BrainRequest,
  type BrainResponse,
  validateBrainResponse
} from "../contracts";

export interface BrainHttpClientOptions {
  baseUrl: string;
  endpoint?: string;
  timeoutMs?: number;
  headers?: Record<string, string> | (() => Promise<Record<string, string>> | Record<string, string>);
}

export type BrainHttpClientConfigMap = Partial<Record<BrainId, BrainHttpClientOptions>>;

export const BRAIN_SERVICE_ENV_VARS: Record<BrainId, string> = {
  "market-intelligence-engine": "MARKET_INTELLIGENCE_ENGINE_URL",
  simuladorPRO: "SIMULADOR_PRO_URL",
  "academic-methodology-engine": "ACADEMIC_METHODOLOGY_ENGINE_URL",
  "strategy-business-engine": "STRATEGY_BUSINESS_ENGINE_URL",
  "operations-feasibility-engine": "OPERATIONS_FEASIBILITY_ENGINE_URL",
  "legal-regulatory-engine-bo": "LEGAL_REGULATORY_ENGINE_BO_URL",
  "organization-hr-engine": "ORGANIZATION_HR_ENGINE_URL",
  "brand-marketing-engine": "BRAND_MARKETING_ENGINE_URL",
  "academic-document-engine": "ACADEMIC_DOCUMENT_ENGINE_URL",
  "defense-qa-engine": "DEFENSE_QA_ENGINE_URL"
};

export class BrainClientError extends Error {
  readonly brainId: BrainId;
  readonly status?: number;

  constructor(message: string, brainId: BrainId, status?: number) {
    super(message);
    this.name = "BrainClientError";
    this.brainId = brainId;
    this.status = status;
  }
}

export class HttpBrainClient implements BrainClient {
  readonly brainId: BrainId;
  private readonly options: BrainHttpClientOptions;

  constructor(brainId: BrainId, options: BrainHttpClientOptions) {
    this.brainId = brainId;
    this.options = options;
  }

  async run<TInput = unknown, TResult = unknown>(
    request: BrainRequest<TInput>
  ): Promise<BrainResponse<TResult>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 30_000);

    try {
      const response = await fetch(this.buildUrl(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(await this.resolveHeaders())
        },
        body: JSON.stringify(request),
        signal: controller.signal
      });

      if (!response.ok) {
        const body = await response.text();
        throw new BrainClientError(
          `Brain ${this.brainId} returned HTTP ${response.status}: ${body}`,
          this.brainId,
          response.status
        );
      }

      const payload = (await response.json()) as unknown;
      return validateBrainResponse<TResult>(payload, this.brainId, request.phase);
    } catch (error) {
      if (error instanceof BrainContractError || error instanceof BrainClientError) {
        throw error;
      }

      const message = error instanceof Error ? error.message : String(error);
      throw new BrainClientError(`Brain ${this.brainId} request failed: ${message}`, this.brainId);
    } finally {
      clearTimeout(timeout);
    }
  }

  private buildUrl(): string {
    const endpoint = this.options.endpoint ?? "/run";
    const baseUrl = this.options.baseUrl.endsWith("/") ? this.options.baseUrl : `${this.options.baseUrl}/`;
    return new URL(endpoint.replace(/^\//, ""), baseUrl).toString();
  }

  private async resolveHeaders(): Promise<Record<string, string>> {
    if (!this.options.headers) {
      return {};
    }

    if (typeof this.options.headers === "function") {
      return this.options.headers();
    }

    return this.options.headers;
  }
}

export function createBrainHttpClient(brainId: BrainId, options: BrainHttpClientOptions): HttpBrainClient {
  return new HttpBrainClient(brainId, options);
}

export function createBrainHttpClients(config: BrainHttpClientConfigMap): Partial<Record<BrainId, BrainClient>> {
  const clients: Partial<Record<BrainId, BrainClient>> = {};

  for (const [brainId, options] of Object.entries(config) as [BrainId, BrainHttpClientOptions][]) {
    clients[brainId] = createBrainHttpClient(brainId, options);
  }

  return clients;
}

export function createBrainHttpClientsFromEnv(
  env: Record<string, string | undefined>,
  defaults: Omit<BrainHttpClientOptions, "baseUrl"> = {}
): Partial<Record<BrainId, BrainClient>> {
  const config: BrainHttpClientConfigMap = {};

  for (const brainId of BRAIN_IDS) {
    const baseUrl = env[BRAIN_SERVICE_ENV_VARS[brainId]];

    if (baseUrl) {
      config[brainId] = {
        ...defaults,
        baseUrl
      };
    }
  }

  return createBrainHttpClients(config);
}
