export function validatePasswordStrength(password) {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length < 8) {
    return 'Password must contain at least 8 characters.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain a lowercase letter.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain an uppercase letter.';
  }
  if (!/\d/.test(password)) {
    return 'Password must contain a digit.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain a special character (e.g. !@#$%).';
  }

  return '';
}
