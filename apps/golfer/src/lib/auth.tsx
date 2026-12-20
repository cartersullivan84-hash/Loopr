import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase, isDemo } from './supabase';

type AuthState = {
  ready: boolean;
  signedIn: boolean;
  email: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string, phone: string) => Promise<{ needsConfirm: boolean }>;
  signOut: () => Promise<void>;
};

const friendly = (m: string) =>
  /failed to fetch|network/i.test(m) ? "Can't reach Loopr right now. Check your internet connection and try again." : m;

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(isDemo);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? null);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, session) => setEmail(session?.user.email ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  const value: AuthState = {
    ready,
    signedIn: email !== null,
    email,
    async signIn(e, password) {
      if (!supabase) return setEmail(e || 'demo@loopr.app');
      const { error } = await supabase.auth.signInWithPassword({ email: e, password });
      if (error) throw new Error(friendly(error.message));
    },
    async signUp(e, password, fullName, phone) {
      if (!supabase) {
        setEmail(e || 'demo@loopr.app');
        return { needsConfirm: false };
      }
      const { data, error } = await supabase.auth.signUp({
        email: e,
        password,
        options: { data: { full_name: fullName, phone } },
      });
      if (error) throw new Error(friendly(error.message));
      return { needsConfirm: !data.session };
    },
    async signOut() {
      if (!supabase) return setEmail(null);
      await supabase.auth.signOut();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
