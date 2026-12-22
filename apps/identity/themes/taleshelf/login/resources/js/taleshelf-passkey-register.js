// Passkey / security key registration for webauthn-register.ftl.
// The WebAuthn options mirror Keycloak's own webauthnRegister.js (base theme) so the server-side
// verification is unchanged. Differences: no window.prompt for the name, browser-dialog
// cancellation and errors stay on the page, and an offline submit waits for the connection
// instead of losing a passkey that already exists on the device.
import { base64url } from 'rfc4648';

const byId = (id) => document.getElementById(id);
const bytes = (value) => base64url.parse(value, { loose: true });
const encode = (buffer) => base64url.stringify(new Uint8Array(buffer), { pad: false });

function publicKeyOptions(input) {
  const publicKey = {
    challenge: bytes(input.challenge),
    rp: { id: input.rpId, name: input.rpEntityName },
    user: { id: bytes(input.userid), name: input.username, displayName: input.username },
    pubKeyCredParams: (input.signatureAlgorithms.length ? input.signatureAlgorithms : [-7]).map(
      (alg) => ({ type: 'public-key', alg }),
    ),
  };
  if (input.attestationConveyancePreference !== 'not specified')
    publicKey.attestation = input.attestationConveyancePreference;
  const selection = {};
  if (input.authenticatorAttachment !== 'not specified')
    selection.authenticatorAttachment = input.authenticatorAttachment;
  if (input.residentKey && input.residentKey !== 'not specified') {
    selection.residentKey = input.residentKey;
    selection.requireResidentKey = input.residentKey === 'required';
  } else if (input.requireResidentKey !== 'not specified') {
    selection.residentKey = input.requireResidentKey === 'Yes' ? 'required' : 'discouraged';
    selection.requireResidentKey = input.requireResidentKey === 'Yes';
  }
  if (input.userVerificationRequirement !== 'not specified')
    selection.userVerification = input.userVerificationRequirement;
  if (Object.keys(selection).length) publicKey.authenticatorSelection = selection;
  if (input.createTimeout !== 0) publicKey.timeout = input.createTimeout * 1000;
  const exclude = existingIds(input);
  if (exclude.length)
    publicKey.excludeCredentials = exclude.map((id) => ({ type: 'public-key', id: bytes(id) }));
  return publicKey;
}
function existingIds(input) {
  return input.excludeCredentialIds ? input.excludeCredentialIds.split(',').filter(Boolean) : [];
}

/** Coarse "Browser · System" like the device list in Taleshelf, no raw user agent. */
function deviceName() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : '';
  const system = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  return [browser, system].filter(Boolean).join(' · ');
}

/**
 * Typed name, otherwise one derived from where the passkey was stored. Keycloak refuses duplicate
 * names, so later ones get a number; the name can be changed in Taleshelf's settings at any time.
 */
function credentialName(input, typed, attachment, transports) {
  const own = typed.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (own) return own;
  const list = transports.split(',');
  const base = list.includes('hybrid')
    ? input.messages.phone
    : attachment === 'cross-platform' || list.some((t) => ['usb', 'nfc', 'ble'].includes(t))
      ? input.messages.key
      : deviceName() || input.messages.fallback;
  const count = existingIds(input).length;
  return count ? base + ' (' + (count + 1) + ')' : base;
}

export function setupRegistration(input) {
  const form = byId('register');
  const button = byId('registerWebAuthn');
  const status = byId('rl-webauthn-status');
  const nameField = byId('rl-passkey-name');
  let created = false;
  const say = (text, tone = 'info') => {
    status.textContent = text;
    status.dataset.tone = tone;
    status.hidden = !text;
  };
  const busy = (value) => {
    button.disabled = value;
    nameField.disabled = value;
    button.setAttribute('aria-busy', String(value));
  };
  if (!window.PublicKeyCredential || !navigator.credentials?.create) {
    say(input.messages.unsupported, 'error');
    button.disabled = true;
    return;
  }
  const submit = () => {
    if (!navigator.onLine) {
      say(input.messages.offline, 'warn');
      return;
    }
    say(input.messages.saving);
    form.requestSubmit();
  };
  // The passkey already exists on the device: save it as soon as the connection is back.
  window.addEventListener('online', () => created && submit());
  // Leaving now would leave a passkey on the device that Taleshelf never received.
  window.addEventListener('beforeunload', (event) => {
    if (created && !form.dataset.submitted) event.preventDefault();
  });
  form.addEventListener('submit', (event) => {
    if (!created || form.dataset.submitted) return event.preventDefault();
    form.dataset.submitted = 'true';
  });
  nameField.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      button.click();
    }
  });
  button.addEventListener('click', async () => {
    if (button.disabled || created) return;
    busy(true);
    say(input.messages.waiting);
    let credential;
    try {
      credential = await navigator.credentials.create({ publicKey: publicKeyOptions(input) });
    } catch (error) {
      busy(false);
      const name = error && error.name;
      if (name === 'NotAllowedError' || name === 'AbortError')
        say(input.messages.cancelled, 'warn');
      else if (name === 'InvalidStateError') say(input.messages.exists, 'warn');
      else say(input.messages.failed, 'error');
      return;
    }
    const transports =
      typeof credential.response.getTransports === 'function'
        ? (credential.response.getTransports() || []).join()
        : '';
    byId('clientDataJSON').value = encode(credential.response.clientDataJSON);
    byId('attestationObject').value = encode(credential.response.attestationObject);
    byId('publicKeyCredentialId').value = encode(credential.rawId);
    byId('transports').value = transports;
    byId('authenticatorAttachment').value = credential.authenticatorAttachment || '';
    byId('authenticatorLabel').value = credentialName(
      input,
      nameField.value,
      credential.authenticatorAttachment || '',
      transports,
    );
    created = true;
    submit();
  });
  button.disabled = false;
}
