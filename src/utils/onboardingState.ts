const ONBOARDING_STORAGE_PREFIX = 'financehub_onboarding_done_v1_';

export function hasCompletedOnboarding(uid: string): boolean {
  if (!uid || typeof localStorage === 'undefined') return true;
  try {
    return localStorage.getItem(`${ONBOARDING_STORAGE_PREFIX}${uid}`) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(uid: string): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${ONBOARDING_STORAGE_PREFIX}${uid}`, '1');
  } catch {
    // Ignore storage unavailability
  }
}
