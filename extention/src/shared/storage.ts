import type { ExperimentConfig } from './types';

const UX_KEY = 'cwpiUxEnabled';
const EXPERIMENT_CONFIG_KEY = 'cwpiExperimentConfig';

export async function getUxEnabled(): Promise<boolean> {
  const result = await chrome.storage.local.get(UX_KEY);
  return Boolean(result[UX_KEY]);
}

export async function setUxEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [UX_KEY]: enabled });
}

export async function getExperimentConfig(): Promise<Partial<ExperimentConfig>> {
  const result = await chrome.storage.local.get(EXPERIMENT_CONFIG_KEY);
  const config = result[EXPERIMENT_CONFIG_KEY];
  if (!config || typeof config !== 'object') {
    return {};
  }
  return config as Partial<ExperimentConfig>;
}

export async function setExperimentConfig(config: ExperimentConfig): Promise<void> {
  await chrome.storage.local.set({ [EXPERIMENT_CONFIG_KEY]: config });
}
