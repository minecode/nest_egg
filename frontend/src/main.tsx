import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import App from './App.tsx'
import { EngineBanner } from './EngineBanner'
import { ErrorBoundary } from './ErrorBoundary'
import { createQueryClient } from './queryClient'
import { ToastProvider } from './Toast'

const queryClient = createQueryClient()

// App-wide providers. Phase 2 adds the engine, folder and session providers here, not in App.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="root">
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <EngineBanner />
          <App />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
