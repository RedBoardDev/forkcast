import type { ReactNode } from "react";
import { useOutboxDrain } from "./use-outbox-drain";

export const CaptureShareHost = ({ children }: { readonly children: ReactNode }) => {
  useOutboxDrain();
  return <>{children}</>;
};
