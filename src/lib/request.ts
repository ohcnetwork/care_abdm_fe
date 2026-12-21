import { sleep } from "@/lib/utils";

type QueryParamValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Array<string | number | boolean | null | undefined>;

type QueryParams = Record<string, QueryParamValue>;

export enum HttpMethod {
  GET = "GET",
  POST = "POST",
  PUT = "PUT",
  PATCH = "PATCH",
  DELETE = "DELETE",
}

/**
 * One concrete HTTP call. A route's `prepare` rewrites the call the UI makes (the upstream
 * care-abdm shape) into the call care_abdm_be serves; `transform` maps the answer back.
 */
export type PreparedCall = {
  path: string;
  method: HttpMethod;
  pathParams: Record<string, string>;
  query: QueryParams;
  body: unknown;
};

interface ApiRoute<TRequest, TResponse> {
  baseUrl?: string;
  method?: HttpMethod;
  path: string;
  TRequest?: TRequest;
  TResponse: TResponse;
  prepare?: (call: PreparedCall) => PreparedCall | Promise<PreparedCall>;
  /** Answer without a request: for screens whose backend route does not exist (yet). */
  offline?: (call: PreparedCall) => TResponse;

  transform?: (data: any, call: PreparedCall) => TResponse | Promise<TResponse>;
}

export const apiRoutes = <
  const T extends Record<string, ApiRoute<unknown, unknown>>,
>(
  routes: T,
): T => {
  return routes;
};

type ExtractRouteParams<T extends string> =
  T extends `${string}{${infer Param}}${infer Rest}`
    ? Param | ExtractRouteParams<Rest>
    : never;

type PathParams<T extends string> = {
  [_ in ExtractRouteParams<T>]: string;
};

interface ApiCallOptions<Route extends ApiRoute<unknown, unknown>> {
  pathParams?: PathParams<Route["path"]>;
  queryParams?: QueryParams;
  body?: Route["TRequest"];
  silent?: boolean | ((response: Response) => boolean);
  signal?: AbortSignal;
  headers?: HeadersInit;
  baseUrl?: string;
}

type HttpErrorCause = Record<string, unknown> | undefined;

export class HttpError extends Error {
  status: number;
  silent: boolean;
  cause?: HttpErrorCause;
  name: "HttpError";

  constructor({
    message,
    status,
    silent,
    cause,
  }: {
    message: string;
    status: number;
    silent: boolean;
    cause?: Record<string, unknown>;
  }) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.silent = silent;
    this.cause = cause;
  }
}
export interface PaginatedResponse<TItem> {
  count: number;
  results: TItem[];
}

const getUrl = (
  path: string,
  query?: QueryParams,
  pathParams?: Record<string, string | number>,
  baseUrl?: string,
) => {
  if (pathParams) {
    path = Object.entries(pathParams).reduce(
      (acc, [key, value]) => acc.replace(`{${key}}`, `${value}`),
      path,
    );
  }
  const url = new URL(path, baseUrl || window.CARE_API_URL);
  if (query) {
    url.search = getQueryParams(query);
  }
  return url.toString();
};

const getQueryParams = (query: QueryParams) => {
  const qParams = new URLSearchParams();

  Object.entries(query).forEach(([key, value]) => {
    if (value == undefined) return;

    if (Array.isArray(value)) {
      value.forEach((v) => qParams.append(key, `${v}`));
      return;
    }

    qParams.set(key, `${value}`);
  });

  return qParams.toString();
};

export function getHeaders(additionalHeaders?: HeadersInit) {
  const headers = new Headers(additionalHeaders);
  const careAccessToken = localStorage.getItem("care_access_token")!;

  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  headers.set("Authorization", `Bearer ${careAccessToken}`);

  return headers;
}

export async function getResponseBody<TData>(res: Response): Promise<TData> {
  if (res.headers.get("content-length") === "0") {
    return null as TData;
  }
  // Read once: a body cannot be read again after a failed `res.json()`.
  const text = await res.text();
  if (!res.headers.get("content-type")?.includes("application/json")) {
    return text as TData;
  }
  try {
    return JSON.parse(text) as TData;
  } catch {
    return text as TData;
  }
}

/**
 * Every call ends: ABDM relays can hang, and a fetch with no deadline leaves a mutation pending
 * (a spinner that never stops). The backend gives up on ABDM after ABDM_HTTP_TIMEOUT (30 s) per
 * call, so 90 s covers a view that makes a few of them.
 */
export const REQUEST_TIMEOUT_MS = 90_000;

export function withTimeout(
  signal?: AbortSignal,
  ms = REQUEST_TIMEOUT_MS,
): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/**
 * care_abdm_be answers failures as `{errors: [{type, code, msg, request_id}]}` (CARE's EMR shape).
 * The screens read the upstream refusal fields (`abdm_code`, `message`, `errors` as a string,
 * `code`, `requestId`, `details`), so both are put on the cause.
 */
export function normalizeErrorBody(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object") {
    return { errors: typeof data === "string" && data ? data : undefined };
  }
  const body = data as Record<string, unknown>;
  const list = Array.isArray(body.errors) ? body.errors : null;
  if (!list) {
    const detail = typeof body.detail === "string" ? body.detail : undefined;
    return detail ? { ...body, errors: detail, message: detail } : body;
  }
  const first = (list[0] ?? {}) as Record<string, unknown>;
  const lines = list
    .map((e) => {
      const err = e as Record<string, unknown>;
      const loc = Array.isArray(err.loc) ? err.loc.join(".") : "";
      const msg = String(err.msg ?? err.message ?? "");
      return loc && err.type !== "abdm_error" ? `${loc}: ${msg}` : msg;
    })
    .filter(Boolean);
  const code = typeof first.code === "string" ? first.code : undefined;
  const requestId =
    typeof first.request_id === "string" ? first.request_id : undefined;
  return {
    ...body,
    errors: lines[0] ?? "Request failed",
    message: lines[0],
    details: lines.length > 1 ? lines : undefined,
    abdm_code: first.type === "abdm_error" ? code : undefined,
    code,
    request_id: requestId,
    requestId,
    raw_errors: list,
  };
}

async function request<Route extends ApiRoute<unknown, unknown>>(
  route: Route,
  options?: ApiCallOptions<Route>,
): Promise<Route["TResponse"]> {
  let call: PreparedCall = {
    path: route.path,
    method: route.method ?? HttpMethod.GET,
    pathParams: { ...((options?.pathParams ?? {}) as Record<string, string>) },
    query: { ...(options?.queryParams ?? {}) },
    body: options?.body,
  };
  if (route.offline) {
    return route.offline(call);
  }
  if (route.prepare) {
    call = await route.prepare(call);
  }

  const url = getUrl(
    call.path,
    Object.keys(call.query).length ? call.query : undefined,
    call.pathParams,
    options?.baseUrl ?? route.baseUrl,
  );

  const fetchOptions: RequestInit = {
    method: call.method,
    headers: getHeaders(options?.headers),
    signal: withTimeout(options?.signal),
  };

  if (call.body !== undefined && call.method !== HttpMethod.GET) {
    fetchOptions.body = JSON.stringify(call.body);
  }

  let res: Response;

  try {
    res = await fetch(url, fetchOptions);
  } catch (error) {
    // A cancelled query stays an AbortError so TanStack Query treats it as cancelled.
    if (options?.signal?.aborted) throw error;
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error("The server took too long to answer. Try again.");
    }
    throw new Error("Network Error");
  }

  const data = await getResponseBody<Route["TResponse"]>(res);

  if (!res.ok) {
    const isSilent =
      typeof options?.silent === "function"
        ? options.silent(res)
        : (options?.silent ?? false);

    throw new HttpError({
      message: "Request Failed",
      status: res.status,
      silent: isSilent,
      cause: normalizeErrorBody(data),
    });
  }

  return route.transform ? await route.transform(data, call) : data;
}

const query = <Route extends ApiRoute<unknown, unknown>>(
  route: Route,
  options?: ApiCallOptions<Route>,
) => {
  return ({ signal }: { signal: AbortSignal }) => {
    return request(route, { ...options, signal });
  };
};

const debouncedQuery = <Route extends ApiRoute<unknown, unknown>>(
  route: Route,
  options?: ApiCallOptions<Route> & { debounceInterval?: number },
) => {
  return async ({ signal }: { signal: AbortSignal }) => {
    await sleep(options?.debounceInterval ?? 500);
    return query(route, { ...options })({ signal });
  };
};
query.debounced = debouncedQuery;

const mutate = <Route extends ApiRoute<unknown, unknown>>(
  route: Route,
  options?: ApiCallOptions<Route>,
) => {
  return (variables: Route["TRequest"]) => {
    return request(route, { ...options, body: variables });
  };
};

/**
 * `retry` for reads: try a dropped connection once more, never a refusal. The host's default
 * retries every error three times with backoff, which held a 4xx page on its skeleton.
 */
export const retryNetworkOnly = (failures: number, error: unknown) =>
  !(error instanceof HttpError) && failures < 1;

export { request, query, mutate };
