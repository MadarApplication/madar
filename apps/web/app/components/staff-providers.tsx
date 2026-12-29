'use client';
import { ToastProvider, TooltipProvider } from '@madar/ui';
import type { ReactNode } from 'react';

/** Kept apart from the public pages and the login, which would download it and never use it. */
export const StaffProviders = ({ children }: { children: ReactNode }) => (
  <TooltipProvider>
    <ToastProvider>{children}</ToastProvider>
  </TooltipProvider>
);
