export const MESSAGE_VERSION = 1 as const;

export type IcePath = 'p2p' | 'turn' | 'unknown';

export interface SnapshotMessage {
  type: 'CWPI_SNAPSHOT';
  version: typeof MESSAGE_VERSION;
  pcId: string;
  ts: number;
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
  icePath: IcePath;
  localCandidateType?: string;
  remoteCandidateType?: string;
  freeze: boolean;
}

export interface WindowSnapshotMessage extends SnapshotMessage {
  cwpi: true;
  source: 'cwpi-injected';
}

export interface EnsureInjectedMessage {
  type: 'CWPI_ENSURE_INJECTED';
  version: typeof MESSAGE_VERSION;
  tabId: number;
}

export interface EnsureInjectedFrameMessage {
  type: 'CWPI_ENSURE_INJECTED_FRAME';
  version: typeof MESSAGE_VERSION;
}

export interface GetStateMessage {
  type: 'CWPI_GET_STATE';
  version: typeof MESSAGE_VERSION;
  tabId: number;
}

export interface SetUxMessage {
  type: 'CWPI_SET_UX';
  version: typeof MESSAGE_VERSION;
  enabled: boolean;
}

export type ExperimentStatus = 'idle' | 'running' | 'stopped' | 'error';

export interface ExperimentConfig {
  scenarioId: string;
  runId: number;
  platform: string;
  browser: string;
  backendUrl: string;
}

export interface ExperimentState {
  status: ExperimentStatus;
  runDbId?: number;
  sampleCount: number;
  durationSec: number;
  elapsedSec: number;
  remainingSec: number;
  startedAtMs?: number;
  endedAtMs?: number;
  lastError?: string;
  config: ExperimentConfig;
}

export interface ExperimentGetStateMessage {
  type: 'CWPI_EXPERIMENT_GET_STATE';
  version: typeof MESSAGE_VERSION;
}

export interface ExperimentUpdateConfigMessage {
  type: 'CWPI_EXPERIMENT_UPDATE_CONFIG';
  version: typeof MESSAGE_VERSION;
  config: ExperimentConfig;
}

export interface ExperimentStartMessage {
  type: 'CWPI_EXPERIMENT_START';
  version: typeof MESSAGE_VERSION;
  tabId: number;
}

export interface ExperimentStopMessage {
  type: 'CWPI_EXPERIMENT_STOP';
  version: typeof MESSAGE_VERSION;
}

export interface PcSummary {
  pcId: string;
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
  icePath: IcePath;
  localCandidateType?: string;
  remoteCandidateType?: string;
  freezeCount: number;
  cwpiBase?: number;
  cwpiExperience?: number;
  verdict?: 'OK' | 'Degraded' | 'Bad';
  lastUpdated: number;
}

export interface StateResponse {
  type: 'CWPI_STATE';
  version: typeof MESSAGE_VERSION;
  tabId: number;
  uxEnabled: boolean;
  pcs: PcSummary[];
  worstPcId?: string;
}

export type RuntimeMessage =
  | SnapshotMessage
  | EnsureInjectedMessage
  | EnsureInjectedFrameMessage
  | GetStateMessage
  | SetUxMessage
  | ExperimentGetStateMessage
  | ExperimentUpdateConfigMessage
  | ExperimentStartMessage
  | ExperimentStopMessage;
