// Fetch para el cliente de Supabase que tolera renovaciones de sesión simultáneas.
//
// Cuando el acceso vence, varias páginas, ventanas o consultas del servidor pueden renovar la
// sesión a la vez con el mismo token. El servidor de inicio de sesión atiende una y responde 409
// ("Too many concurrent token refresh requests") a las demás mientras la primera no termina.
// Supabase trata ese 409 como un error definitivo: borra la sesión y la consulta sigue sin
// usuario, que termina en "permission denied" y en la pantalla de error. Reintentar después de
// unos instantes devuelve la sesión ya renovada (dentro del intervalo de reutilización).

const RETRY_DELAYS_MS = [250, 600, 1200];

type Fetch = typeof fetch;

function requestUrl(input: Parameters<Fetch>[0]) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function isSessionRefreshRequest(input: Parameters<Fetch>[0]) {
  const url = requestUrl(input);
  return url.includes("/auth/v1/token") && url.includes("grant_type=refresh_token");
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createAuthRetryFetch(
  baseFetch: Fetch = (...args) => fetch(...args),
  delays: readonly number[] = RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<unknown> = wait
): Fetch {
  return async (input, init) => {
    if (!isSessionRefreshRequest(input)) return baseFetch(input, init);
    let response = await baseFetch(input, init);
    for (const delay of delays) {
      if (response.status !== 409) break;
      await sleep(delay);
      response = await baseFetch(input, init);
    }
    return response;
  };
}
