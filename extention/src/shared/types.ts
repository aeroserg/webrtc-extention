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
  | SetUxMessage;
