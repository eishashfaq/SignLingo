import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

import {
  changePassword as apiChangePassword,
  configureAuthSessionHandlers,
  deactivateMyAccount as apiDeactivateMyAccount,
  getMyProfile,
  loginUser,
  logoutAllSessions,
  logoutSession,
  registerUser,
  updateMyProfile,
} from '../services/api';
import {
  clearStoredTokens,
  getStoredTokens,
} from '../services/authStorage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  const handleSessionExpired = useCallback((message) => {
    setUser(null);
    setSessionNotice(
      message || 'Your session has expired. Please log in again.'
    );
  }, []);

  useEffect(() => {
    configureAuthSessionHandlers({
      onSessionExpired: handleSessionExpired,
    });

    return () => {
      configureAuthSessionHandlers({});
    };
  }, [handleSessionExpired]);

  const restoreSession = useCallback(async () => {
    setIsRestoring(true);

    try {
      const { accessToken, refreshToken } = await getStoredTokens();

      if (!accessToken && !refreshToken) {
        setUser(null);
        return;
      }

      const profile = await getMyProfile();
      setUser(profile);
      setSessionNotice('');
    } catch (error) {
      setUser(null);

      if (error?.status === 401) {
        await clearStoredTokens();
        setSessionNotice('Your session has expired. Please log in again.');
      } else {
        setSessionNotice(
          'Unable to verify your saved session. Please check your connection and log in.'
        );
      }
    } finally {
      setIsRestoring(false);
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const signIn = useCallback(async ({ email, password }) => {
    await loginUser({ email, password });

    try {
      const profile = await getMyProfile();
      setUser(profile);
      setSessionNotice('');
      return profile;
    } catch (error) {
      await clearStoredTokens();
      setUser(null);
      throw error;
    }
  }, []);

  const signUp = useCallback(
    async ({ fullName, email, password, phone = null, displayName = null }) => {
      await registerUser({
        fullName,
        email,
        password,
        phone,
        displayName,
      });

      try {
        const profile = await getMyProfile();
        setUser(profile);
        setSessionNotice('');
        return profile;
      } catch (error) {
        await clearStoredTokens();
        setUser(null);
        throw error;
      }
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    const profile = await getMyProfile();
    setUser(profile);
    return profile;
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const updated = await updateMyProfile(payload);
    setUser(updated);
    return updated;
  }, []);

  const changeUserPassword = useCallback(
    async ({ currentPassword, newPassword }) => {
      await apiChangePassword({ currentPassword, newPassword });
      await clearStoredTokens();
      setUser(null);
      setSessionNotice(
        'Password updated successfully. Please log in with your new password.'
      );
    },
    []
  );

  const signOut = useCallback(async () => {
    try {
      await logoutSession();
    } finally {
      setUser(null);
      setSessionNotice('');
    }
  }, []);

  const signOutAll = useCallback(async () => {
    try {
      await logoutAllSessions();
    } finally {
      setUser(null);
      setSessionNotice('');
    }
  }, []);

  const deactivateAccount = useCallback(async () => {
    await apiDeactivateMyAccount();
    setUser(null);
    setSessionNotice('Your account has been deactivated.');
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice('');
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isRestoring,
        isAuthenticated: Boolean(user),
        sessionNotice,
        clearSessionNotice,
        restoreSession,
        signIn,
        signUp,
        refreshProfile,
        updateProfile,
        changeUserPassword,
        signOut,
        signOutAll,
        deactivateAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
