const UX_KEY = 'cwpiUxEnabled';

export async function getUxEnabled(): Promise<boolean> {
  const result = await chrome.storage.local.get(UX_KEY);
  return Boolean(result[UX_KEY]);
}

export async function setUxEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [UX_KEY]: enabled });
}
