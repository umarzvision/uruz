/**
 * Normalize Tajikistan phone numbers to "+992 XX XXX XXXX".
 * Supports 9-digit local numbers ("444448888", "90-123-45-67"), "+992...", "992...", "8992...".
 */
export function normalizeTjPhone(raw: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  let local = '';

  if (digits.length === 9) {
    local = digits;
  } else if (digits.length === 12 && digits.startsWith('992')) {
    local = digits.slice(3);
  } else if (digits.length === 13 && digits.startsWith('8992')) {
    local = digits.slice(4);
  } else if (digits.length === 10 && digits.startsWith('8') && !digits.startsWith('8992')) {
    local = digits.slice(1);
  } else if (digits.length >= 9 && digits.includes('992')) {
    const idx = digits.indexOf('992');
    const candidate = digits.slice(idx + 3, idx + 12);
    if (candidate.length === 9) local = candidate;
  }

  if (local.length === 9) {
    return `+992 ${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5, 9)}`;
  }

  return raw.trim();
}

export function phoneDigitsOnly(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function buildTelHref(phone: string): string {
  const digits = phoneDigitsOnly(normalizeTjPhone(phone));
  return digits ? `tel:+${digits}` : '';
}

export function buildWhatsAppHref(phone: string): string {
  const digits = phoneDigitsOnly(normalizeTjPhone(phone));
  return digits ? `https://wa.me/${digits}` : '';
}

export function buildTelegramPhoneHref(phone: string): string {
  const digits = phoneDigitsOnly(normalizeTjPhone(phone));
  return digits ? `https://t.me/+${digits}` : '';
}
