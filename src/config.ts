// Google OAuth "Web application" client ID.
// Set it at build time (VITE_GOOGLE_CLIENT_ID) or paste it once in the app
// (stored in this browser only).

const LS_KEY = "exsync.clientId";

export function getClientId(): string | null {
  const fromEnv = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  try {
    return localStorage.getItem(LS_KEY);
  } catch {
    return null;
  }
}

export function setClientId(id: string) {
  try {
    localStorage.setItem(LS_KEY, id.trim());
  } catch {
    /* storage unavailable */
  }
}

/** Name of the Drive folder that holds the drawings. */
export const DRIVE_FOLDER_NAME = "Excalidraw";
