import fs from 'fs';
import path from 'path';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface FirebaseProjectMeta {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  rawToken: string;
}

function loadProjectMeta(): FirebaseProjectMeta {
  const fallbackConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  let fileProjectId = '';
  let fileDatabaseId = '(default)';
  if (fs.existsSync(fallbackConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(fallbackConfigPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      fileProjectId = parsed.projectId || '';
      fileDatabaseId = parsed.firestoreDatabaseId || '(default)';
    } catch {
      // Ignore malformed config file
    }
  }
  return {
    projectId: (process.env.FIREBASE_PROJECT_ID || fileProjectId).trim(),
    firestoreDatabaseId: (process.env.FIRESTORE_DATABASE_ID || fileDatabaseId).trim(),
  };
}

let cachedMeta: FirebaseProjectMeta | null = null;
let cachedApp: App | null = null;
let cachedDb: Firestore | null = null;
let adminFirestoreUsable: boolean | null = null;

export function getFirebaseProjectMeta(): FirebaseProjectMeta {
  if (!cachedMeta) {
    cachedMeta = loadProjectMeta();
  }
  return cachedMeta;
}

export function getAdminApp(): App | null {
  if (cachedApp) return cachedApp;
  const meta = getFirebaseProjectMeta();
  if (!meta.projectId) return null;

  const existing = getApps();
  cachedApp =
    existing.length > 0
      ? existing[0]
      : initializeApp({
          projectId: meta.projectId,
        });
  return cachedApp;
}

export function getAdminFirestore(): Firestore | null {
  if (adminFirestoreUsable === false) return null;
  if (cachedDb) return cachedDb;
  const app = getAdminApp();
  if (!app) return null;
  const meta = getFirebaseProjectMeta();
  cachedDb = meta.firestoreDatabaseId && meta.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, meta.firestoreDatabaseId)
    : getFirestore(app);
  return cachedDb;
}

export function isAdminAuthReady(): boolean {
  return Boolean(getAdminApp() && getFirebaseProjectMeta().projectId);
}

export function isAdminCredentialsError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  return (
    msg.includes('could not load the default credentials') ||
    msg.includes('unable to detect a project id') ||
    msg.includes('metadata server') ||
    msg.includes('default credentials')
  );
}

export function markAdminFirestoreUnavailable(): void {
  adminFirestoreUsable = false;
}

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = authorizationHeader.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;
  const token = match[1]?.trim();
  return token && token.length >= 20 ? token : null;
}

export async function verifyFirebaseBearerToken(
  authorizationHeader?: string
): Promise<
  | { ok: true; caller: VerifiedCaller }
  | { ok: false; status: 401 | 403 | 503; error: string; reason: string }
> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Sesi autentikasi diperlukan untuk mengakses layanan AI.',
      reason: 'missing_or_malformed_bearer_token',
    };
  }

  const app = getAdminApp();
  if (!app) {
    return {
      ok: false,
      status: 503,
      error: 'Verifikasi autentikasi server belum terkonfigurasi.',
      reason: 'admin_sdk_not_initialized',
    };
  }

  try {
    const decoded = await getAuth(app).verifyIdToken(token);
    if (!decoded.uid) {
      return {
        ok: false,
        status: 401,
        error: 'Token sesi tidak valid.',
        reason: 'missing_uid_claim',
      };
    }
    if (!decoded.email_verified) {
      return {
        ok: false,
        status: 403,
        error: 'Verifikasi email diperlukan sebelum menggunakan fitur AI.',
        reason: 'email_not_verified',
      };
    }
    return {
      ok: true,
      caller: {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : '',
        emailVerified: true,
        rawToken: token,
      },
    };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    return {
      ok: false,
      status: 401,
      error:
        code === 'auth/id-token-expired'
          ? 'Sesi Anda telah kedaluwarsa. Silakan muat ulang atau masuk kembali.'
          : 'Token sesi tidak valid atau kedaluwarsa.',
      reason: code || 'invalid_id_token',
    };
  }
}

/**
 * Verifies active workspace membership without ever trusting client-supplied roles.
 * Uses Admin Firestore when ADC is present (Cloud Run), and safely falls back to
 * Firestore REST API using the caller's verified Firebase ID token in local dev previews.
 */
export async function verifyActiveWorkspaceMembership(params: {
  workspaceId: string;
  uid: string;
  idToken: string;
}): Promise<{ allowed: boolean; role?: string; reason?: string }> {
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const memberSnap = await adminDb
        .doc(`workspaces/${params.workspaceId}/members/${params.uid}`)
        .get();
      if (!memberSnap.exists) {
        return { allowed: false, reason: 'member_not_found' };
      }
      const data = memberSnap.data() as { status?: string; role?: string } | undefined;
      if (!data || data.status !== 'ACTIVE') {
        return { allowed: false, reason: 'member_inactive' };
      }
      return { allowed: true, role: data.role };
    } catch (err) {
      if (!isAdminCredentialsError(err)) {
        return { allowed: false, reason: 'admin_firestore_check_failed' };
      }
      markAdminFirestoreUnavailable();
    }
  }

  // Fallback for local/preview environments without ADC: let Firestore rules verify via caller token
  const meta = getFirebaseProjectMeta();
  const dbSegment = meta.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    meta.projectId
  )}/databases/${encodeURIComponent(dbSegment)}/documents/workspaces/${encodeURIComponent(
    params.workspaceId
  )}/members/${encodeURIComponent(params.uid)}`;

  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.idToken}`,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!resp.ok) {
      return { allowed: false, reason: `firestore_rest_${resp.status}` };
    }
    const payload = (await resp.json()) as {
      fields?: {
        status?: { stringValue?: string };
        role?: { stringValue?: string };
      };
    };
    const status = payload.fields?.status?.stringValue;
    const role = payload.fields?.role?.stringValue;
    if (status !== 'ACTIVE') {
      return { allowed: false, reason: 'member_inactive_rest' };
    }
    return { allowed: true, role };
  } catch {
    return { allowed: false, reason: 'membership_verification_unreachable' };
  }
}
