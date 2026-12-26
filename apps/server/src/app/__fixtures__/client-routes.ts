// Records the requests of API client factories and compares them with registered server routes.
// Test-only: shared by the drift spec and the module test kit.

export type EndpointFactory = (client: never) => Record<string, unknown>;

const PARAM = 'P4R4M';
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

export function normalise(method: string, url: string): string {
  const pathOnly = url
    .split('?')[0]
    .split(PARAM)
    .join(':param')
    .replace(/:[^/]+/g, ':param');
  const trimmed = pathOnly.length > 1 ? pathOnly.replace(/\/$/, '') : pathOnly;
  return `${method.toUpperCase()} ${trimmed}`;
}

/** Calls every function of every factory with placeholder arguments and records the requests. */
export function recordClientCalls(factories: Record<string, EndpointFactory>): {
  calls: Map<string, string[]>;
} {
  const calls = new Map<string, string[]>();
  for (const [factoryName, factory] of Object.entries(factories)) {
    let current: string[] = [];
    const fakeClient = {
      ...Object.fromEntries(
        HTTP_METHODS.map(method => [
          method,
          (url: string) => {
            current.push(normalise(method, url));
            return Promise.resolve(undefined);
          },
        ]),
      ),
      // Downloads and the SSE stream URL are plain GET requests.
      getBlob: (url: string) => {
        current.push(normalise('get', url));
        return Promise.resolve({ blob: new Blob(), contentDisposition: null });
      },
      postBinary: (url: string) => {
        current.push(normalise('post', url));
        return Promise.resolve(undefined);
      },
      buildUrl: (url: string) => {
        current.push(normalise('get', url));
        return url;
      },
    };
    const endpoint = factory(fakeClient as never);
    for (const [name, fn] of Object.entries(endpoint)) {
      if (typeof fn !== 'function') continue;
      current = [];
      void (fn as (...args: string[]) => unknown)(PARAM, PARAM, PARAM, PARAM);
      calls.set(`${factoryName}.${name}`, current);
    }
  }
  return { calls };
}

/** `name: call` for every client call the server does not register. */
export function unregisteredCalls(calls: Map<string, string[]>, routes: Set<string>): string[] {
  return [...calls].flatMap(([name, list]) =>
    list.filter(call => !routes.has(call)).map(call => `${name}: ${call}`),
  );
}
