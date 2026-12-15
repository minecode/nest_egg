import { QueryClient } from '@tanstack/react-query'

/** Every query and mutation is an engine call. The engine is local (dev server, Phase 2 worker): a
 *  failure is a real answer (validation, missing tab, crash), not a flaky network, so retrying only
 *  repeats the error three times and delays it by seconds. Hence retry: 0 (Phase 1 open item). */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: 0 },
      mutations: { retry: 0 },
    },
  })
}
