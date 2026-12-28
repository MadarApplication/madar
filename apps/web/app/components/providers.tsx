'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Direction } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import { ApiFailure } from '../lib/api';

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // A refusal will not change by asking again. A lost connection might.
            retry: (count, error) => count < 2 && error instanceof ApiFailure && error.isTemporary,
          },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <Direction.Provider dir="rtl">
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </Direction.Provider>
  );
}
