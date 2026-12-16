import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  GoogleAuthProvider,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  isNativeCapacitor,
  nativeGoogleSignIn,
  nativeGoogleSignOut,
  registerAppResumeListener,
} from '../lib/capacitor';
import { auth, db } from '../lib/firebase';
import { logAppError } from '../services/errorReporting';
import { parseFriendlySyncError } from '../services/workspaceInviteService';
import { ensureUserProfileAndWorkspace, updateUserProfileData } from '../services/workspaceService';
import type { UserPrivateInfo, UserProfile } from '../types/finance';
import { useTheme } from './ThemeContext';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  userPrivateInfo: UserPrivateInfo | null;
  profileLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendResetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<boolean>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateProfileInfo: (updates: {
    displayName?: string;
    photoURL?: string;
    phone?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function mapFirebaseAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak sesuai. Periksa kembali kredensial Anda.';
    case 'auth/email-already-in-use':
      return 'Alamat email ini sudah terdaftar. Silakan masuk menggunakan akun tersebut.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter dengan kombinasi huruf dan angka.';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/popup-closed-by-user':
      return 'Jendela masuk Google ditutup sebelum proses selesai.';
    case 'auth/popup-blocked':
      return isNativeCapacitor()
        ? 'Login popup tidak didukung di WebView Android. Gunakan tombol Masuk dengan Google native atau Email & Kata Sandi.'
        : 'Popup masuk diblokir oleh peramban. Izinkan popup untuk melanjutkan.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Metode login popup tidak didukung pada lingkungan WebView ini. Gunakan Masuk dengan Google native atau Email & Kata Sandi.';
    case 'auth/operation-not-allowed':
      return 'Metode login Email/Password belum diaktifkan di Firebase Console. Gunakan Masuk dengan Google atau aktifkan Email/Password di Firebase Console > Authentication > Sign-in method.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Tunggu beberapa saat sebelum mencoba lagi.';
    case 'auth/requires-recent-login':
      return 'Demi keamanan, silakan masuk ulang terlebih dahulu sebelum mengubah kata sandi.';
    default:
      return error instanceof Error ? error.message : 'Terjadi kendala autentikasi.';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { theme, setTheme } = useTheme();
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerifiedState, setEmailVerifiedState] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [userPrivateInfo, setUserPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const bootstrappedUidRef = useRef<string | null>(null);
  const themeRef = useRef(theme);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    void getRedirectResult(auth).catch((error) => {
      setAuthError(mapFirebaseAuthError(error));
    });

    const unsubscribe = onIdTokenChanged(auth, async (user) => {
      setFirebaseUser(user);
      setEmailVerifiedState(Boolean(user?.emailVerified));
      setAuthReady(true);

      if (!user) {
        bootstrappedUidRef.current = null;
        setUserProfile(null);
        setUserPrivateInfo(null);
        setProfileLoading(false);
        return;
      }

      if (user.emailVerified && bootstrappedUidRef.current !== user.uid) {
        setProfileLoading(true);
        try {
          // Ensure Firestore receives a fresh JWT containing email_verified: true
          const tokenResult = await user.getIdTokenResult();
          if (!tokenResult.claims.email_verified) {
            await user.getIdToken(true);
          }

          const profile = await ensureUserProfileAndWorkspace(user, themeRef.current);
          bootstrappedUidRef.current = user.uid;
          setUserProfile(profile);
          if (profile.theme && profile.theme !== themeRef.current) {
            setTheme(profile.theme);
          }
        } catch (err) {
          console.error('Gagal menginisialisasi profil pengguna:', err);
          setAuthError(
            parseFriendlySyncError(err, 'Gagal memuat atau membuat profil pengguna di Firestore.')
          );
        } finally {
          setProfileLoading(false);
        }
      }
    });

    return unsubscribe;
  }, [setTheme]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerifiedState) return;

    const uid = firebaseUser.uid;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setUserProfile(snap.data() as UserProfile);
        }
      },
      (error) => {
        logAppError(
          'Auth:ProfileListener',
          error instanceof Error ? error.message : String(error),
          {
            path: `users/${uid}`,
          }
        );
      }
    );

    const unsubPrivate = onSnapshot(
      doc(db, 'users', uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) {
          setUserPrivateInfo(snap.data() as UserPrivateInfo);
        }
      },
      (error) => {
        logAppError(
          'Auth:PrivateListener',
          error instanceof Error ? error.message : String(error),
          {
            path: `users/${uid}/private/info`,
          }
        );
      }
    );

    return () => {
      unsubProfile();
      unsubPrivate();
    };
  }, [authReady, firebaseUser, emailVerifiedState]);

  // Refresh auth user and force JWT token refresh on Android app resume after verifying email externally
  useEffect(() => {
    return registerAppResumeListener(() => {
      const current = auth.currentUser;
      if (current && !current.emailVerified) {
        void current
          .reload()
          .then(async () => {
            if (auth.currentUser?.emailVerified) {
              await auth.currentUser.getIdToken(true);
              setFirebaseUser(auth.currentUser);
              setEmailVerifiedState(true);
            }
          })
          .catch(() => {});
      }
    });
  }, []);

  const clearAuthError = () => setAuthError(null);

  const loginWithGoogle = async () => {
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    if (isNativeCapacitor()) {
      try {
        const idToken = await nativeGoogleSignIn();
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
        return;
      } catch (nativeErr) {
        const msg = mapFirebaseAuthError(nativeErr);
        setAuthError(msg);
        throw new Error(msg, { cause: nativeErr });
      }
    }

    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectError) {
          const msg = mapFirebaseAuthError(redirectError);
          setAuthError(msg);
          throw new Error(msg, { cause: redirectError });
        }
      }
      const msg = mapFirebaseAuthError(error);
      setAuthError(msg);
      throw new Error(msg, { cause: error });
    }
  };

  // Expose helper on window for optional native bridge integration
  useEffect(() => {
    if (!isNativeCapacitor()) return;
    const bridge = window as unknown as {
      __financeHubSignInWithGoogleIdToken?: (idToken: string) => Promise<void>;
    };
    bridge.__financeHubSignInWithGoogleIdToken = async (idToken: string) => {
      const credential = GoogleAuthProvider.credential(idToken);
      await signInWithCredential(auth, credential);
    };
    return () => {
      delete bridge.__financeHubSignInWithGoogleIdToken;
    };
  }, []);

  const loginWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      const msg = mapFirebaseAuthError(error);
      setAuthError(msg);
      throw new Error(msg, { cause: error });
    }
  };

  const registerWithEmail = async (name: string, email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await sendEmailVerification(cred.user);
    } catch (error) {
      const msg = mapFirebaseAuthError(error);
      setAuthError(msg);
      throw new Error(msg, { cause: error });
    }
  };

  const sendResetPassword = async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error) {
      const msg = mapFirebaseAuthError(error);
      setAuthError(msg);
      throw new Error(msg, { cause: error });
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (error) {
      const msg = mapFirebaseAuthError(error);
      setAuthError(msg);
      throw new Error(msg, { cause: error });
    }
  };

  const refreshAuthUser = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    await auth.currentUser.reload();
    if (!auth.currentUser.emailVerified) {
      setEmailVerifiedState(false);
      return false;
    }

    // Force-refresh ID token so Firestore Security Rules immediately see email_verified == true
    await auth.currentUser.getIdToken(true);
    setFirebaseUser(auth.currentUser);
    setEmailVerifiedState(true);

    if (bootstrappedUidRef.current !== auth.currentUser.uid) {
      setProfileLoading(true);
      try {
        const profile = await ensureUserProfileAndWorkspace(auth.currentUser, themeRef.current);
        bootstrappedUidRef.current = auth.currentUser.uid;
        setUserProfile(profile);
      } finally {
        setProfileLoading(false);
      }
    }
    return true;
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!auth.currentUser || !auth.currentUser.email) {
      throw new Error('Akun email tidak tersedia untuk perubahan kata sandi.');
    }
    try {
      const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
      await updatePassword(auth.currentUser, newPassword);
    } catch (error) {
      const msg = mapFirebaseAuthError(error);
      throw new Error(msg, { cause: error });
    }
  };

  const updateProfileInfo = async (updates: {
    displayName?: string;
    photoURL?: string;
    phone?: string;
  }) => {
    if (!auth.currentUser) throw new Error('Sesi pengguna tidak aktif.');
    const authProfilePatch: { displayName?: string; photoURL?: string | null } = {};
    if (updates.displayName) {
      authProfilePatch.displayName = updates.displayName.trim();
    }
    if (updates.photoURL !== undefined) {
      const trimmedUrl = updates.photoURL.trim();
      if (!trimmedUrl) {
        authProfilePatch.photoURL = null;
      } else if (/^https?:\/\//i.test(trimmedUrl)) {
        authProfilePatch.photoURL = trimmedUrl;
      }
    }
    if (Object.keys(authProfilePatch).length > 0) {
      await updateProfile(auth.currentUser, authProfilePatch);
    }
    await updateUserProfileData(auth.currentUser.uid, updates);
  };

  const logout = async () => {
    setAuthError(null);
    await nativeGoogleSignOut();
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        userProfile,
        userPrivateInfo,
        profileLoading,
        authError,
        clearAuthError,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        sendResetPassword,
        resendVerificationEmail,
        refreshAuthUser,
        changePassword,
        updateProfileInfo,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider');
  return ctx;
}
