import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type ApiClient, createApiClient } from "./client";
import { clearSession, loadSession, type Session, saveSession } from "./session-store";

type SessionState =
  | { readonly status: "loading" }
  | { readonly status: "unpaired" }
  | { readonly status: "paired"; readonly session: Session; readonly api: ApiClient };

interface SessionContextValue {
  readonly state: SessionState;
  readonly signIn: (session: Session) => Promise<void>;
  readonly signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

const toState = (session: Session | null): SessionState =>
  session === null
    ? { status: "unpaired" }
    : {
        status: "paired",
        session,
        api: createApiClient({ baseUrl: session.serverUrl, getToken: () => session.token }),
      };

export const SessionProvider = ({ children }: { readonly children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const current = useRef(state);
  const applySession = useCallback((session: Session | null) => {
    const next = toState(session);
    current.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    let active = true;
    loadSession()
      .catch(() => null)
      .then((session) => {
        if (active) applySession(session);
      });
    return () => {
      active = false;
    };
  }, [applySession]);

  const signIn = useCallback(
    async (session: Session) => {
      await saveSession(session);
      queryClient.clear();
      applySession(session);
    },
    [applySession, queryClient],
  );

  const signOut = useCallback(async () => {
    // A revocation response from the previous server can arrive after a new pairing.
    if (state.status !== "paired" || current.current !== state) return;
    await clearSession();
    if (current.current !== state) return;
    queryClient.clear();
    applySession(null);
  }, [applySession, queryClient, state]);

  const value = useMemo(() => ({ state, signIn, signOut }), [state, signIn, signOut]);
  return <SessionContext value={value}>{children}</SessionContext>;
};

export const useSession = (): SessionContextValue => {
  const value = useContext(SessionContext);
  if (value === null) throw new Error("useSession must be used inside SessionProvider");
  return value;
};

/** The API client of a paired device. Only screens behind the pairing guard call it. */
export const useApi = (): ApiClient => {
  const { state } = useSession();
  if (state.status !== "paired") throw new Error("useApi called before pairing");
  return state.api;
};
