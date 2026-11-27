/*
 * ctx.js - the session that every screen can read.
 * ================================================================
 * Holds three things:
 *   server  where the backend lives (available before sign-in too,
 *           so the address can be corrected from the login screen)
 *   session the JWT returned by /api/auth/login
 *   user    the account the token belongs to
 *
 * The token and user are written to secure storage on sign-in, so a
 * restart lands the user straight back on the dashboard.
 *
 * Pattern follows the Expo Router authentication guide:
 * https://docs.expo.dev/router/advanced/authentication/
 */

import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
} from 'react';

import { auth, DEFAULT_SERVER } from './api';
import { getJSON, setJSON, removeItem, getItem, setItem } from './storage';

const SessionContext = createContext(null);

const SESSION_KEY = 'maize.session';
const SERVER_KEY = 'maize.server';

export function useSession() {
  const value = useContext(SessionContext);
  if (!value)
    throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [server, setServerState] = useState(DEFAULT_SERVER);
  const [isLoading, setIsLoading] = useState(true);

  /* Read the stored token, the saved server address, and (best
     effort) confirm the token still works. */
  useEffect(() => {
    let alive = true;
    (async () => {
      const [saved, savedServer] = await Promise.all([
        getJSON(SESSION_KEY),
        getItem(SERVER_KEY),
      ]);
      if (!alive) return;
      if (savedServer) setServerState(savedServer);
      if (saved && saved.token) {
        setSession(saved.token);
        setUser(saved.user || null);
        try {
          const fresh = await auth.me(savedServer || DEFAULT_SERVER, saved.token);
          if (alive) setUser(fresh);
        } catch (e) {
          // Expired or deleted account - drop back to the sign-in screen.
          if (alive) {
            setSession(null);
            setUser(null);
            await removeItem(SESSION_KEY);
          }
        }
      }
      if (alive) setIsLoading(false);
    })();
    return () => { alive = false; };
  }, []);

  const persist = useCallback(async (token, account) => {
    await setJSON(SESSION_KEY, { token, user: account });
    setSession(token);
    setUser(account);
  }, []);

  const signIn = useCallback(async (result, address) => {
    if (address) {
      await setItem(SERVER_KEY, address);
      setServerState(address);
    }
    await persist(result.token, result.user);
    return result.user;
  }, [persist]);

  const signOut = useCallback(async () => {
    await removeItem(SESSION_KEY);
    setSession(null);
    setUser(null);
  }, []);

  const setServer = useCallback(async (address) => {
    const clean = String(address || '').trim().replace(/\/+$/, '');
    await setItem(SERVER_KEY, clean);
    setServerState(clean || DEFAULT_SERVER);
    return clean || DEFAULT_SERVER;
  }, []);

  /* Re-read the account so profile edits show up immediately. */
  const refreshUser = useCallback(async () => {
    if (!session) return null;
    try {
      const fresh = await auth.me(server, session);
      setUser(fresh);
      return fresh;
    } catch (e) { return null; }
  }, [session, server]);

  /* After a 401 anywhere else in the app, call this to bounce back
     to the sign-in screen rather than showing stale numbers. */
  const expire = useCallback(() => {
    setSession(null);
    setUser(null);
    removeItem(SESSION_KEY);
  }, []);

  const value = useMemo(() => ({
    session, user, server, isLoading,
    signIn, signOut, setServer, refreshUser, expire,
  }), [session, user, server, isLoading,
       signIn, signOut, setServer, refreshUser, expire]);

  return (
    <SessionContext.Provider value={value}>
      {children}
    </SessionContext.Provider>
  );
}
