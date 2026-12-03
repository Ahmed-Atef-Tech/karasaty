// Google sign-in (Google Identity Services token flow) + minimal Drive v3 client.
// Scope drive.file: the app only sees files it created itself (or files you
// import through it) — it can't read the rest of your Drive.

import { DRIVE_FOLDER_NAME } from "./config";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const SCOPES = `${DRIVE_SCOPE} openid email`;
const TOKEN_KEY = "exsync.token";
const EMAIL_KEY = "exsync.email";
const FOLDER_KEY = "exsync.folderId";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
export const EXCALIDRAW_MIME = "application/vnd.excalidraw+json";

export class AuthError extends Error {
  constructor(msg = "انتهت الجلسة، سجّل دخولك تاني") {
    super(msg);
  }
}
/** Signed in, but the Drive permission box was left unticked on the consent screen. */
export class MissingDriveScopeError extends Error {
  constructor() {
    super(
      "ناقص إذن Google Drive. اضغط «ربط حساب Google» تاني، وفي شاشة الأذونات علّم على الخانة بتاعة Drive قبل ما تدوس متابعة.",
    );
  }
}
export class OfflineError extends Error {
  constructor() {
    super("مفيش إنترنت");
  }
}

interface StoredToken {
  token: string;
  expiresAt: number;
}

/* ------------------------------------------------------------------ auth */

// minimal typings for the bits of GIS we use
interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type: string; message?: string }) => void;
  requestAccessToken: (o?: { prompt?: string; login_hint?: string }) => void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: Record<string, unknown>) => TokenClient;
          revoke: (token: string, cb?: () => void) => void;
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;
let tokenClient: TokenClient | null = null;

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new OfflineError());
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

function readToken(): StoredToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as StoredToken;
    return t.expiresAt - 60_000 > Date.now() ? t : null;
  } catch {
    return null;
  }
}

export function hasValidToken() {
  return readToken() !== null;
}

export function getEmail(): string | null {
  return localStorage.getItem(EMAIL_KEY);
}

export function wasSignedIn(): boolean {
  return !!localStorage.getItem(EMAIL_KEY);
}

/**
 * Ask Google for an access token. Must be called from a user gesture (click)
 * the first time, because Google opens a popup.
 */
export async function signIn(clientId: string): Promise<void> {
  await loadGis();
  if (!tokenClient) {
    tokenClient = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: () => {},
    });
  }
  const tc = tokenClient;
  await new Promise<void>((resolve, reject) => {
    tc.callback = (r) => {
      if (r.error || !r.access_token) {
        reject(new Error(r.error_description || r.error || "فشل تسجيل الدخول"));
        return;
      }
      // Google lets people untick individual permissions. Without drive.file
      // every Drive call comes back 403, so refuse the token and say why.
      const granted = (r.scope ?? "").split(/\s+/);
      if (!granted.includes(DRIVE_SCOPE)) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(EMAIL_KEY);
        reject(new MissingDriveScopeError());
        return;
      }
      const stored: StoredToken = {
        token: r.access_token,
        expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000,
      };
      localStorage.setItem(TOKEN_KEY, JSON.stringify(stored));
      resolve();
    };
    tc.error_callback = (e) =>
      reject(new Error(e.type === "popup_closed" ? "اتقفلت نافذة تسجيل الدخول" : e.message || e.type));
    const hint = getEmail() ?? undefined;
    tc.requestAccessToken({ prompt: "consent", login_hint: hint });
  });

  // remember who is signed in (also used as login_hint next time)
  try {
    const me = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${readToken()!.token}` },
    }).then((r) => r.json());
    if (me.email) localStorage.setItem(EMAIL_KEY, me.email);
  } catch {
    /* not critical */
  }
}

export function signOut() {
  const t = readToken();
  if (t && window.google) window.google.accounts.oauth2.revoke(t.token);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(EMAIL_KEY);
  localStorage.removeItem(FOLDER_KEY);
}

/* ------------------------------------------------------------------ http */

async function gfetch(url: string, init: RequestInit = {}): Promise<Response> {
  const t = readToken();
  if (!t) throw new AuthError();
  if (!navigator.onLine) throw new OfflineError();
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: `Bearer ${t.token}` },
    });
  } catch {
    throw new OfflineError();
  }
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    throw new AuthError();
  }
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json())?.error?.message ?? "";
    } catch {
      /* ignore */
    }
    // 403 + "scopes" means the Drive permission was never granted: drop the
    // token so the next click shows the consent screen again.
    if (res.status === 403 && /scope/i.test(detail)) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EMAIL_KEY);
      throw new MissingDriveScopeError();
    }
    throw new Error(`Drive ${res.status}: ${detail}`);
  }
  return res;
}

/* ------------------------------------------------------------------ drive */
//
// Layout on Drive (mirrors the app):
//   Excalidraw/                         ← root folder
//     شغل/                              ← folder      appProperties.exsync = "folder"
//       خطة المشروع/                    ← notebook    appProperties.exsync = "notebook" (+ category, cover)
//         cover.jpg                     ← custom cover appProperties.exsync = "cover"
//         صفحة 1.excalidraw             ← page        appProperties.exsync = "page" (+ order)

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  md5Checksum?: string;
  modifiedTime: string;
  size?: string;
  version: string;
  trashed?: boolean;
}

export const FOLDER_MIME = "application/vnd.google-apps.folder";
const FIELDS = "id,name,mimeType,parents,appProperties,md5Checksum,modifiedTime,size,version";

let rootVerified = false;

/** id of the "Excalidraw" root folder (created on first use). */
export async function getRootId(): Promise<string> {
  const cached = localStorage.getItem(FOLDER_KEY);
  if (cached && rootVerified) return cached;
  if (cached) {
    const f = await getMeta(cached);
    if (f) {
      rootVerified = true;
      return cached;
    }
    localStorage.removeItem(FOLDER_KEY);
  }
  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and 'root' in parents and trashed=false`,
  );
  const found = await gfetch(`${API}/files?q=${q}&fields=files(id)&spaces=drive`).then((r) =>
    r.json(),
  );
  let id: string | undefined = found.files?.[0]?.id;
  if (!id) id = (await createFolder(DRIVE_FOLDER_NAME, "root", {})).id;
  localStorage.setItem(FOLDER_KEY, id);
  rootVerified = true;
  return id;
}

/**
 * Everything this app can see. With the drive.file scope that is exactly the
 * files and folders the app created, so one paginated query is enough.
 */
export async function listAll(): Promise<DriveItem[]> {
  const q = encodeURIComponent("trashed=false");
  const out: DriveItem[] = [];
  let pageToken = "";
  do {
    const res = await gfetch(
      `${API}/files?q=${q}&fields=nextPageToken,files(${FIELDS})&pageSize=1000&spaces=drive` +
        (pageToken ? `&pageToken=${pageToken}` : ""),
    ).then((r) => r.json());
    out.push(...(res.files as DriveItem[]));
    pageToken = res.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

export async function getMeta(id: string): Promise<DriveItem | null> {
  try {
    const f = (await gfetch(`${API}/files/${id}?fields=${FIELDS},trashed`).then((r) =>
      r.json(),
    )) as DriveItem;
    return f.trashed ? null : f;
  } catch (e) {
    if (is404(e)) return null;
    throw e;
  }
}

export function is404(e: unknown) {
  return e instanceof Error && e.message.startsWith("Drive 404");
}

export async function download(id: string): Promise<string> {
  return gfetch(`${API}/files/${id}?alt=media`).then((r) => r.text());
}

export async function downloadBlob(id: string): Promise<Blob> {
  return gfetch(`${API}/files/${id}?alt=media`).then((r) => r.blob());
}

type Props = Record<string, string | null>;

export async function createFolder(name: string, parent: string, appProperties: Props) {
  return gfetch(`${API}/files?fields=${FIELDS}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent], appProperties }),
  }).then((r) => r.json() as Promise<DriveItem>);
}

export async function createFile(
  name: string,
  parent: string,
  mime: string,
  content: string | Blob,
  appProperties: Props,
): Promise<DriveItem> {
  const boundary = "exsync" + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name, parents: [parent], mimeType: mime, appProperties }) +
      `\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  return gfetch(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  }).then((r) => r.json());
}

export async function updateContent(
  id: string,
  content: string | Blob,
  mime = EXCALIDRAW_MIME,
): Promise<DriveItem> {
  return gfetch(`${UPLOAD}/files/${id}?uploadType=media&fields=${FIELDS}`, {
    method: "PATCH",
    headers: { "Content-Type": mime },
    body: content,
  }).then((r) => r.json());
}

/** Rename / change properties / move (addParents + removeParents). */
export async function patchMeta(
  id: string,
  meta: { name?: string; appProperties?: Props },
  move?: { add: string; remove?: string },
): Promise<DriveItem> {
  let qs = `fields=${FIELDS}`;
  if (move) {
    qs += `&addParents=${move.add}`;
    if (move.remove) qs += `&removeParents=${move.remove}`;
  }
  return gfetch(`${API}/files/${id}?${qs}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(meta),
  }).then((r) => r.json());
}

export async function trash(id: string): Promise<void> {
  try {
    await gfetch(`${API}/files/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
  } catch (e) {
    if (!is404(e)) throw e;
  }
}
