import React, { createContext, useContext, useEffect, useState } from 'react';
import { getAuthToken, MobileAPI, setAuthToken, UserProfile } from '../config/api';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  reimbursementCap: number;
  locations: string[];
  loginUnified: (identifier: string, password: string) => Promise<UserProfile>;
  loginWorker: (workerId: string, password: string) => Promise<void>;
  loginAdmin: (pin: string) => Promise<void>;
  completeRecoveryLogin: (code: string, newPassword: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({} as AuthContextValue);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [reimbursementCap, setReimbursementCap] = useState(120);
  const [locations, setLocations] = useState<string[]>(['Hermosillo', 'Chihuahua', 'Mexicali']);

  const refreshSettings = async () => {
    try {
      const s = await MobileAPI.getSettings();
      setReimbursementCap(s.reimbursementCap);
      if (s.locations?.length) setLocations(s.locations);
    } catch {
      // keep defaults
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const token = await getAuthToken();
        if (token) {
          const me = await MobileAPI.getMe();
          setUser(me);
          await refreshSettings();
        }
      } catch {
        await setAuthToken(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  /** Unified intelligent login: sets user & role ('admin' | 'worker') from API response. */
  const loginUnified = async (identifier: string, password: string): Promise<UserProfile> => {
    const profile = await MobileAPI.login(identifier, password);
    setUser(profile);
    await refreshSettings();
    return profile;
  };

  const loginWorker = async (workerId: string, password: string) => {
    const profile = await MobileAPI.loginWorker(workerId, password);
    setUser(profile);
    await refreshSettings();
  };

  const loginAdmin = async (pin: string) => {
    const profile = await MobileAPI.loginAdmin(pin);
    setUser(profile);
    await refreshSettings();
  };

  const completeRecoveryLogin = async (code: string, newPassword: string) => {
    const res = await MobileAPI.verifyRecovery(code, newPassword);
    setUser(res.user);
    await refreshSettings();
    return res.user;
  };

  const logout = async () => {
    await setAuthToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        reimbursementCap,
        locations,
        loginUnified,
        loginWorker,
        loginAdmin,
        completeRecoveryLogin,
        logout,
        refreshSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
