const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/v1/${path.replace(/^\/+/, "")}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError("Não foi possível conectar à API. Verifique se o gateway está online.", 0);
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = getErrorMessage(body) ?? `A solicitação falhou (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return body as T;
}

function getErrorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || !("message" in body)) return undefined;
  const message = body.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
    return message.join(", ");
  }
  return undefined;
}
