const GitHubDB = (() => {
  const BASE_URL = `https://api.github.com/repos/${APP_CONFIG.GITHUB_OWNER}/${APP_CONFIG.GITHUB_REPO}/contents`;
  const etagCache = new Map();
  const rawPayloadCache = new Map();
  const assetMemoryCache = new Map();

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => (bin += String.fromCharCode(b)));
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(b64.replace(/\n/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function packRecord(obj, schema) {
    const packed = {};
    for (const [cleanKey, obfKey] of Object.entries(schema)) {
      packed[obfKey] = obj[cleanKey];
    }
    return packed;
  }

  function unpackRecord(packed, schema) {
    const obj = {};
    for (const [cleanKey, obfKey] of Object.entries(schema)) {
      obj[cleanKey] = packed[obfKey];
    }
    return obj;
  }

  async function readRawFile(filePath, useEtag = false, fallbackValue = []) {
    const headers = {
      Authorization: `Bearer ${APP_CONFIG.getToken()}`,
      Accept: 'application/vnd.github+json'
    };

    if (useEtag && etagCache.has(filePath)) {
      headers['If-None-Match'] = etagCache.get(filePath);
    }

    const res = await fetch(`${BASE_URL}/${filePath}?ref=${APP_CONFIG.GITHUB_BRANCH}`, {
      headers,
      cache: 'no-store'
    });

    if (res.status === 304 && rawPayloadCache.has(filePath)) {
      return { notModified: true, sha: null, payload: rawPayloadCache.get(filePath) };
    }

    if (res.status === 404) {
      return { notModified: false, sha: null, payload: fallbackValue };
    }
    if (!res.ok) throw new Error(`GitHub Read Error: ${res.status}`);

    const newEtag = res.headers.get('ETag');
    if (newEtag) etagCache.set(filePath, newEtag);

    const data = await res.json();
    const decryptedText = base64ToUtf8(data.content);
    const payload = await CipherEngine.decrypt(decryptedText);
    rawPayloadCache.set(filePath, payload);

    return { notModified: false, sha: data.sha, payload };
  }

  async function writeEncryptedPayload(filePath, packedPayload, sha) {
    const encryptedPayload = await CipherEngine.encrypt(packedPayload);
    const body = {
      message: `sync: ${Date.now()}`,
      content: utf8ToBase64(encryptedPayload),
      branch: APP_CONFIG.GITHUB_BRANCH
    };
    if (sha) body.sha = sha;

    return fetch(`${BASE_URL}/${filePath}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${APP_CONFIG.getToken()}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
  }

  async function mutateCollection(filePath, schema, mutatorFn, retries = 3) {
    for (let attempt = 0; attempt < retries; attempt++) {
      const { sha, payload: packedItems } = await readRawFile(filePath, false, []);
      const unpackedList = (Array.isArray(packedItems) ? packedItems : []).map(item =>
        unpackRecord(item, schema)
      );

      const updatedList = await mutatorFn(unpackedList);
      const repackedList = updatedList.map(item => packRecord(item, schema));
      const putRes = await writeEncryptedPayload(filePath, repackedList, sha);

      if (putRes.ok) {
        etagCache.delete(filePath);
        rawPayloadCache.set(filePath, repackedList);
        return updatedList;
      }
      if (putRes.status === 409 && attempt < retries - 1) continue;
      throw new Error(`GitHub Write Error: ${putRes.status}`);
    }
  }

  async function fetchCollection(filePath, schema, useEtag = false) {
    const { notModified, payload } = await readRawFile(filePath, useEtag, []);
    const list = Array.isArray(payload) ? payload : [];
    return {
      notModified,
      data: list.map(item => unpackRecord(item, schema))
    };
  }

  function normalizeSettings(rawObj) {
    const unpacked = unpackRecord(rawObj || {}, APP_CONFIG.SETTINGS_SCHEMA);
    return {
      globalChatLocked: Boolean(unpacked.globalChatLocked),
      chatWhitelist: Array.isArray(unpacked.chatWhitelist) ? unpacked.chatWhitelist : [],
      registrationLocked: Boolean(unpacked.registrationLocked)
    };
  }

  async function getSettings(useEtag = false) {
    const { notModified, payload } = await readRawFile(APP_CONFIG.FILES.SETTINGS, useEtag, {});
    return {
      notModified,
      data: normalizeSettings(payload)
    };
  }

  async function mutateSettings(mutatorFn, retries = 3) {
    for (let attempt = 0; attempt < retries; attempt++) {
      const { sha, payload } = await readRawFile(APP_CONFIG.FILES.SETTINGS, false, {});
      const current = normalizeSettings(payload);
      const updated = await mutatorFn(current);
      const repacked = packRecord(updated, APP_CONFIG.SETTINGS_SCHEMA);
      const putRes = await writeEncryptedPayload(APP_CONFIG.FILES.SETTINGS, repacked, sha);

      if (putRes.ok) {
        etagCache.delete(APP_CONFIG.FILES.SETTINGS);
        rawPayloadCache.set(APP_CONFIG.FILES.SETTINGS, repacked);
        return updated;
      }
      if (putRes.status === 409 && attempt < retries - 1) continue;
      throw new Error(`GitHub Settings Error: ${putRes.status}`);
    }
  }

  async function uploadEncryptedAsset(dataUrl) {
    const rand = Math.random().toString(36).slice(2, 8);
    const assetPath = `${APP_CONFIG.MEDIA_DIR}/img_${Date.now()}_${rand}.bin`;
    const encryptedPayload = await CipherEngine.encrypt({ dataUrl });

    const res = await fetch(`${BASE_URL}/${assetPath}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${APP_CONFIG.getToken()}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: `media: ${Date.now()}`,
        content: utf8ToBase64(encryptedPayload),
        branch: APP_CONFIG.GITHUB_BRANCH
      })
    });

    if (!res.ok) throw new Error(`Media Upload Error: ${res.status}`);
    assetMemoryCache.set(assetPath, dataUrl);
    return assetPath;
  }

  async function readEncryptedAsset(assetPath) {
    if (assetMemoryCache.has(assetPath)) {
      return assetMemoryCache.get(assetPath);
    }

    const res = await fetch(`${BASE_URL}/${assetPath}?ref=${APP_CONFIG.GITHUB_BRANCH}`, {
      headers: {
        Authorization: `Bearer ${APP_CONFIG.getToken()}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (!res.ok) throw new Error(`Media Read Error: ${res.status}`);

    const data = await res.json();
    const decrypted = await CipherEngine.decrypt(base64ToUtf8(data.content));
    assetMemoryCache.set(assetPath, decrypted.dataUrl);
    return decrypted.dataUrl;
  }

  return {
    getUsers: (useEtag = false) => fetchCollection(APP_CONFIG.FILES.USERS, APP_CONFIG.USER_SCHEMA, useEtag),
    mutateUsers: (fn) => mutateCollection(APP_CONFIG.FILES.USERS, APP_CONFIG.USER_SCHEMA, fn),
    getMessages: (useEtag = false) => fetchCollection(APP_CONFIG.FILES.MESSAGES, APP_CONFIG.MSG_SCHEMA, useEtag),
    mutateMessages: (fn) => mutateCollection(APP_CONFIG.FILES.MESSAGES, APP_CONFIG.MSG_SCHEMA, fn),
    getSettings,
    mutateSettings,
    uploadEncryptedAsset,
    readEncryptedAsset
  };
})();