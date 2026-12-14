import { deleteUser, type User } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { nativeGoogleSignOut } from '../lib/capacitor';

export class ReauthenticationRequiredError extends Error {
  constructor() {
    super(
      'Demi keamanan, masukkan ulang kata sandi atau login ulang sebelum menghapus akun permanen.'
    );
    this.name = 'ReauthenticationRequiredError';
  }
}

/**
 * Google Play compliant User Account & Personal Data Deletion flow:
 * 1. Deletes user-owned subcollections (budgetSettings, workspaceRefs, private/info) and root user profile.
 * 2. Clears local App Lock / Notification / Onboarding caches for this UID.
 * 3. Deletes the Firebase Auth account cleanly (requesting re-auth if Firebase requires recent login).
 */
export async function deleteUserAccountAndPersonalData(user: User): Promise<void> {
  const uid = user.uid;

  // Attempt deleteUser pre-check OR run cleanup then deleteUser:
  // Note: If we clear user profile docs first and deleteUser throws auth/requires-recent-login,
  // user would still be signed in without profile doc. Better: verify or handle gracefully:
  // Calling deleteUser AFTER deleting personal docs is standard, OR if requires-recent-login happens,
  // AuthContext won't crash because profile recreates on next login — EVEN BETTER:
  // Clean personal docs right BEFORE deleteUser ONLY if recent auth < 5 min, otherwise prompt re-auth proactively!
  const lastSignInTime = user.metadata.lastSignInTime
    ? new Date(user.metadata.lastSignInTime).getTime()
    : 0;
  const ageMs = Date.now() - lastSignInTime;
  if (!lastSignInTime || ageMs > 4 * 60 * 1000) {
    throw new ReauthenticationRequiredError();
  }

  // Delete personal budget settings
  await Promise.allSettled([
    deleteDoc(doc(db, 'users', uid, 'budgetSettings', 'daily')),
    deleteDoc(doc(db, 'users', uid, 'budgetSettings', 'smart')),
    deleteDoc(doc(db, 'users', uid, 'private', 'info')),
  ]);

  // Delete personal workspace references
  try {
    const refsSnap = await getDocs(collection(db, 'users', uid, 'workspaceRefs'));
    await Promise.allSettled(
      refsSnap.docs.map((d) => deleteDoc(doc(db, 'users', uid, 'workspaceRefs', d.id)))
    );
  } catch {
    // Non-fatal if already empty
  }

  // Delete root user profile document
  await deleteDoc(doc(db, 'users', uid)).catch(() => {});

  // Clean local preferences / App Lock / Onboarding keys for this UID
  try {
    if (typeof localStorage !== 'undefined') {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && (k.includes(uid) || k === 'financehub_ai_base_url')) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore localStorage unavailability
  }

  try {
    await deleteUser(user);
    await nativeGoogleSignOut();
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/requires-recent-login') {
      throw new ReauthenticationRequiredError();
    }
    throw err instanceof Error
      ? err
      : new Error('Gagal menghapus akun Firebase Authentication.');
  }
}
