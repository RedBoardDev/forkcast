import { AsyncLocalStorage } from "node:async_hooks";

export interface Principal {
  readonly kind: "owner" | "device";
  readonly id: string;
}

export interface RequestContext {
  readonly requestId: string;
  principal?: Principal;
}

const store = new AsyncLocalStorage<RequestContext>();

/** Always `run`, never `enterWith`, so a context cannot leak into unrelated work. */
export const runWithContext = <T>(context: RequestContext, fn: () => T): T =>
  store.run(context, fn);

export const setPrincipal = (principal: Principal): void => {
  const context = store.getStore();
  if (context !== undefined) context.principal = principal;
};

export const logMixin = (): Record<string, unknown> => {
  const context = store.getStore();
  if (context === undefined) return {};
  return context.principal === undefined
    ? { requestId: context.requestId }
    : { requestId: context.requestId, principal: context.principal };
};
