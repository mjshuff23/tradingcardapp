import {
  ReactNode,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AuthSession,
  AuthUser,
  getCurrentSession,
  login as loginRequest,
  logout as logoutRequest,
  signup as signupRequest,
} from './api';

type AuthContextValue = {
  user: AuthUser | null;
  authenticated: boolean;
  demoLoginAvailable: boolean;
  loading: boolean;
  acceptSession: (session: AuthSession) => void;
  refresh: () => Promise<AuthSession>;
  login: (payload: { email: string; password: string }) => Promise<AuthSession>;
  signup: (payload: { username: string; email: string; password: string }) => Promise<AuthSession>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession>({ authenticated: false, user: null });
  const [loading, setLoading] = useState(true);

  const version = useRef(0);
  const acceptSession = (next: AuthSession) => {
    version.current++;
    setSession(next);
    setLoading(false);
  };

  const refresh = async () => {
    const id = ++version.current;
    const nextSession = await getCurrentSession();
    if (version.current === id) setSession(nextSession);
    return nextSession;
  };

  useEffect(() => {
    let active = true;
    const id = version.current;
    void getCurrentSession()
      .then((next) => { if (active && id === version.current) setSession(next); })
      .catch(() => { /* Keep the current session if initialization fails. */ })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session.user,
      authenticated: session.authenticated,
      demoLoginAvailable: session.demoLoginAvailable === true,
      loading,
      refresh,
      acceptSession,
      login: async (payload) => {
        const nextSession = await loginRequest(payload);
        acceptSession(nextSession);
        return nextSession;
      },
      signup: async (payload) => {
        const nextSession = await signupRequest(payload);
        acceptSession(nextSession);
        return nextSession;
      },
      logout: async () => {
        acceptSession(await logoutRequest());
      },
    }),
    [loading, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider.');
  }
  return context;
}
