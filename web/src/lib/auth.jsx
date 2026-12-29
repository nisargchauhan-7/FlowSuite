import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, get, onSessionExpired, post, refreshSession, setAccessToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [state, setState] = useState({ status: 'loading', session: null });

  const loadSession = useCallback(async () => {
    const session = await get('/auth/me');
    setState({ status: 'authed', session });
    return session;
  }, []);

  const clear = useCallback(() => {
    setAccessToken(null);
    qc.clear();
    setState({ status: 'anon', session: null });
  }, [qc]);

  useEffect(() => {
    onSessionExpired(clear);
    (async () => {
      try {
        await refreshSession(); // restores the session from the httpOnly cookie after a reload
        await loadSession();
      } catch {
        setState({ status: 'anon', session: null });
      }
    })();
  }, [clear, loadSession]);

  const adopt = useCallback(
    async (tokens) => {
      setAccessToken(tokens.accessToken);
      qc.clear();
      return loadSession();
    },
    [loadSession, qc],
  );

  const value = useMemo(() => {
    const perms = new Set(state.session?.permissions ?? []);
    return {
      ...state,
      can: (p) => perms.has(p),
      entitled: (e) => Boolean(state.session?.plan?.entitlements?.includes(e)),
      reload: loadSession,
      // Returns { twoFactorRequired, challengeToken } when a second step is needed, otherwise signs in.
      login: async (email, password) => {
        const r = await post('/auth/login', { email, password });
        if (r.twoFactorRequired) return r;
        await adopt(r);
        return null;
      },
      verifyTwoFactor: async (challengeToken, code) => {
        const r = await post('/auth/2fa/verify', { challengeToken, code });
        await adopt(r);
        return { recoveryCodesLeft: r.recoveryCodesLeft };
      },
      register: async (body) => adopt(await post('/auth/register', body)),
      adopt,
      logout: async () => {
        try {
          await post('/auth/logout', {});
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
        }
        clear();
      },
    };
  }, [state, adopt, clear, loadSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
