export const queryKeys = {
  customer: (token: string) => ['customer', token] as const,
  customerAll: ['customer'] as const,
  advisorMe: ['advisor', 'me'] as const,
  queue: ['advisor', 'queue'] as const,
  advisorRo: (roId: string) => ['advisor', 'ro', roId] as const,
  simCatalog: ['sim', 'catalog'] as const,
  simRos: ['sim', 'ros'] as const,
  simOutbox: ['sim', 'outbox'] as const,
  simMedia: (roId: string) => ['sim', 'media', roId] as const,
}
