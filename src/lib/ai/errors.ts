import type { AiErrorCode, ApiResult } from "./contracts";

export class AiError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}
export async function apiResult<T>(action: () => Promise<T>): Promise<ApiResult<T>> {
  try {
    return { ok: true, data: await action() };
  } catch (error) {
    if (error instanceof AiError) return { ok: false, code: error.code, message: error.message };
    return {
      ok: false,
      code: "PROVIDER_UNAVAILABLE",
      message: "Não foi possível concluir a operação. Tente novamente.",
    };
  }
}
