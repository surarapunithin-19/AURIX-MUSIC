export interface PasswordChecklist {
  minLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  withinMaxLength: boolean;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  checklist: PasswordChecklist;
  isValid: boolean;
}

export const USERNAME_REGEX = /^[a-zA-Z0-9_]+$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Strips ASCII control characters and collapses excessive whitespace for plain-text fields.
 */
export function sanitizePlainText(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
}

export function validateDisplayName(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = sanitizePlainText(String(raw ?? ''));
  if (!value) {
    return { ok: false, error: 'Display name is required' };
  }
  if (value.length > 40) {
    return { ok: false, error: 'Display name must be 40 characters or fewer' };
  }
  return { ok: true, value };
}

export function validateUsername(
  raw: string
): { ok: true; value: string; normalized: string } | { ok: false; error: string } {
  const value = sanitizePlainText(String(raw ?? ''));
  if (!value) {
    return { ok: false, error: 'Username is required' };
  }
  if (value.length < 3 || value.length > 20) {
    return { ok: false, error: 'Username must be 3–20 characters' };
  }
  if (!USERNAME_REGEX.test(value)) {
    return { ok: false, error: 'Username can only use letters, numbers, and underscores' };
  }
  return { ok: true, value, normalized: value.toLowerCase() };
}

export function validateEmail(
  raw: string
): { ok: true; value: string; normalized: string } | { ok: false; error: string } {
  const value = sanitizePlainText(String(raw ?? ''));
  if (!value) {
    return { ok: false, error: 'Email is required' };
  }
  if (value.length > 120 || !EMAIL_REGEX.test(value)) {
    return { ok: false, error: 'Enter a valid email address' };
  }
  return { ok: true, value, normalized: value.toLowerCase() };
}

export function evaluatePasswordStrength(raw: string): PasswordStrengthResult {
  const password = String(raw ?? '');
  const checklist: PasswordChecklist = {
    minLength: password.length >= 8,
    hasLetter: /[a-zA-Z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    withinMaxLength: password.length <= 72,
  };

  if (!password) {
    return { score: 0, label: 'Empty', checklist, isValid: false };
  }

  let points = 0;
  if (checklist.minLength) points += 1;
  if (checklist.hasLetter) points += 1;
  if (checklist.hasNumber) points += 1;
  if (password.length >= 12 && (/[^a-zA-Z0-9]/.test(password) || /[A-Z]/.test(password))) {
    points += 1;
  }

  const isValid =
    Boolean(password.trim()) &&
    checklist.minLength &&
    checklist.hasLetter &&
    checklist.hasNumber &&
    checklist.withinMaxLength;

  const clamped = Math.max(1, Math.min(4, points)) as 1 | 2 | 3 | 4;
  const labelMap: Record<1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };

  return {
    score: clamped,
    label: labelMap[clamped],
    checklist,
    isValid,
  };
}

export function validatePassword(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const password = String(raw ?? '');
  if (!password || !password.trim()) {
    return { ok: false, error: 'Password is required' };
  }
  if (password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters' };
  }
  if (password.length > 72) {
    return { ok: false, error: 'Password must be 72 characters or fewer' };
  }
  if (!/[a-zA-Z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one letter' };
  }
  if (!/[0-9]/.test(password)) {
    return { ok: false, error: 'Password must include at least one number' };
  }
  return { ok: true, value: password };
}

export interface RegisterValidationInput {
  displayName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword?: string;
}

export function validateRegistrationInput(
  input: RegisterValidationInput,
  options: { requireConfirmMatch?: boolean } = {}
): {
  ok: boolean;
  fieldErrors: Partial<Record<'displayName' | 'username' | 'email' | 'password' | 'confirmPassword', string>>;
  sanitized: {
    displayName: string;
    username: string;
    email: string;
    password: string;
  };
} {
  const fieldErrors: Partial<
    Record<'displayName' | 'username' | 'email' | 'password' | 'confirmPassword', string>
  > = {};

  const dn = validateDisplayName(input.displayName);
  if (!dn.ok) fieldErrors.displayName = dn.error;

  const un = validateUsername(input.username);
  if (!un.ok) fieldErrors.username = un.error;

  const em = validateEmail(input.email);
  if (!em.ok) fieldErrors.email = em.error;

  const pw = validatePassword(input.password);
  if (!pw.ok) fieldErrors.password = pw.error;

  if (options.requireConfirmMatch || input.confirmPassword !== undefined) {
    if (!input.confirmPassword) {
      fieldErrors.confirmPassword = 'Confirm your password';
    } else if (input.password !== input.confirmPassword) {
      fieldErrors.confirmPassword = "Passwords don't match";
    }
  }

  return {
    ok: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    sanitized: {
      displayName: dn.ok ? dn.value : sanitizePlainText(String(input.displayName ?? '')),
      username: un.ok ? un.normalized : sanitizePlainText(String(input.username ?? '')).toLowerCase(),
      email: em.ok ? em.normalized : sanitizePlainText(String(input.email ?? '')).toLowerCase(),
      password: String(input.password ?? ''),
    },
  };
}

export function validateSignInInput(input: { identifier: string; password: string }): {
  ok: boolean;
  fieldErrors: Partial<Record<'identifier' | 'password', string>>;
  identifier: string;
  password: string;
} {
  const fieldErrors: Partial<Record<'identifier' | 'password', string>> = {};
  const identifier = sanitizePlainText(String(input.identifier ?? '')).toLowerCase();
  const password = String(input.password ?? '');

  if (!identifier) {
    fieldErrors.identifier = 'Enter your username or email';
  }
  if (!password) {
    fieldErrors.password = 'Enter your password';
  }

  return {
    ok: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    identifier,
    password,
  };
}
