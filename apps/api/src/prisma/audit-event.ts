import { AsyncLocalStorage } from 'node:async_hooks';

export const requestCorrelation = new AsyncLocalStorage<string>();

type ActorType =
  | 'EMPLOYEE'
  | 'PATIENT'
  | 'SYSTEM'
  | 'PROVIDER'
  | 'UNAUTHENTICATED';
type Outcome = 'SUCCESS' | 'FAILURE' | 'DENIED';

export function auditContext(
  actorType: ActorType,
  outcome: Outcome = 'SUCCESS',
) {
  return { actorType, outcome, correlationId: requestCorrelation.getStore() };
}
