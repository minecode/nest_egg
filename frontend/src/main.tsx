import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import App from './App.tsx'
import { ErrorBoundary } from './ErrorBoundary'
import { ToastProvider } from './Toast'

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })

// App-wide providers. Phase 2 adds the engine, folder and session providers here, not in App.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="root">
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
