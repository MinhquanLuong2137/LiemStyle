/**
 * MODULE MÃ HÓA ĐỘC LẬP (CipherEngine)
 * Hiện tại sử dụng Web Crypto API (AES-GCM 256-bit + PBKDF2).
 * Khi muốn nâng cấp lên thuật toán cao hơn (ví dụ RSA lai AES hoặc ChaCha20),
 * bạn chỉ cần thay đổi nội dung bên trong 2 hàm encrypt() và decrypt().
 */
const CipherEngine = (() => {
  const ALGO_VERSION = 'v1';

  async function deriveKey(secret) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: enc.encode('crimson-ivory-static-salt-v1'),
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  function arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  return {
    async encrypt(plainObject) {
      const key = await deriveKey(APP_CONFIG.ENCRYPTION_SECRET);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(JSON.stringify(plainObject));
      const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

      return JSON.stringify({
        _v: ALGO_VERSION,
        _i: arrayBufferToBase64(iv),
        _d: arrayBufferToBase64(cipherBuffer)
      });
    },

    async decrypt(cipherString) {
      if (!cipherString || !cipherString.trim()) return [];
      const parsed = JSON.parse(cipherString);
      const key = await deriveKey(APP_CONFIG.ENCRYPTION_SECRET);
      const iv = new Uint8Array(base64ToArrayBuffer(parsed._i));
      const data = base64ToArrayBuffer(parsed._d);

      const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
      return JSON.parse(new TextDecoder().decode(plainBuffer));
    }
  };
})();