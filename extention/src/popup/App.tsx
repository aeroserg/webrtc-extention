import { useEffect, useMemo, useRef, useState } from 'react';
import { CWPI_CONFIG, normalizeMetrics } from '../shared/cwpi';
import {
  MESSAGE_VERSION,
  type GetStateMessage,
  type PcSummary,
  type SetUxMessage,
  type StateResponse
} from '../shared/types';

const POLL_INTERVAL_MS = 1000;
const HAS_CHROME_RUNTIME =
  typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage) && Boolean(chrome.tabs?.query);
const MOCK_PC_ID = 'pc-mock-1';

function formatCwpi(value?: number): string {
  return value === undefined ? '—' : value.toFixed(2);
}

function formatMs(value?: number): string {
  return value === undefined ? '—' : `${Math.round(value)} ms`;
}

function formatLoss(value?: number): string {
  return value === undefined ? '—' : `${(value * 100).toFixed(2)}%`;
}

function formatBitrate(value?: number): string {
  return value === undefined ? '—' : `${(value / 1_000_000).toFixed(2)} Mbps`;
}

function formatNorm(value?: number): string {
  return value === undefined ? '—' : value.toFixed(2);
}

function formatContribution(value?: number): string {
  return value === undefined ? '—' : value.toFixed(3);
}

function formatCandidateType(value?: string): string {
  return value ? value.toUpperCase() : '—';
}

function verdictClass(verdict?: PcSummary['verdict']): string {
  if (verdict === 'OK') {
    return 'verdict ok';
  }
  if (verdict === 'Degraded') {
    return 'verdict degraded';
  }
  if (verdict === 'Bad') {
    return 'verdict bad';
  }
  return 'verdict';
}

async function queryActiveTabId(): Promise<number | null> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tabs[0]?.id;
  return typeof tabId === 'number' ? tabId : null;
}

function verdictForMock(value: number): PcSummary['verdict'] {
  if (value >= 0.75) {
    return 'OK';
  }
  if (value >= 0.6) {
    return 'Degraded';
  }
  return 'Bad';
}

function buildMockState(uxEnabled: boolean, tick: number): StateResponse {
  const wave = Math.sin(tick / 4);
  const cwpiBase = Math.max(0, Math.min(1, 0.78 + 0.12 * wave));
  const freezeCount = uxEnabled && tick % 10 < 2 ? 1 : 0;
  const penalty = freezeCount > 0 ? 0.9 : 1.0;
  const cwpiExperience = uxEnabled ? cwpiBase * penalty : undefined;
  const verdict = verdictForMock(uxEnabled ? cwpiExperience ?? cwpiBase : cwpiBase);

  return {
    type: 'CWPI_STATE',
    version: MESSAGE_VERSION,
    tabId: 0,
    uxEnabled,
    pcs: [
      {
        pcId: MOCK_PC_ID,
        rttMs: 70 + 20 * (1 + wave),
        jitterMs: 6 + 2 * (1 - wave),
        lossRate: 0.01 + 0.01 * Math.max(0, Math.sin(tick / 6)),
        bitrateBps: 2_000_000 + 400_000 * Math.cos(tick / 5),
        icePath: tick % 20 < 10 ? 'p2p' : 'turn',
        localCandidateType: 'host',
        remoteCandidateType: tick % 20 < 10 ? 'srflx' : 'relay',
        freezeCount,
        cwpiBase,
        cwpiExperience,
        verdict,
        lastUpdated: Date.now()
      }
    ],
    worstPcId: MOCK_PC_ID
  };
}

export default function App(): JSX.Element {
  const [tabId, setTabId] = useState<number | null>(null);
  const [state, setState] = useState<StateResponse | null>(null);
  const [selectedPcId, setSelectedPcId] = useState<string | undefined>(undefined);
  const [uxEnabled, setUxEnabled] = useState(false);
  const mockTickRef = useRef(0);

  useEffect(() => {
    if (!HAS_CHROME_RUNTIME) {
      return;
    }
    void queryActiveTabId().then((id) => {
      if (id === null) {
        return;
      }
      setTabId(id);
      chrome.runtime.sendMessage({
        type: 'CWPI_ENSURE_INJECTED',
        version: MESSAGE_VERSION,
        tabId: id
      });
    });
  }, []);

  useEffect(() => {
    if (!HAS_CHROME_RUNTIME || tabId === null) {
      return;
    }

    let mounted = true;

    const tick = async () => {
      const message: GetStateMessage = {
        type: 'CWPI_GET_STATE',
        version: MESSAGE_VERSION,
        tabId
      };
      try {
        const response = (await chrome.runtime.sendMessage(message)) as StateResponse;
        if (mounted) {
          setState(response);
          setUxEnabled(response.uxEnabled);
        }
      } catch {
        if (mounted) {
          setState(null);
        }
      }
    };

    void tick();
    const interval = window.setInterval(() => void tick(), POLL_INTERVAL_MS);

    return () => {
      mounted = false;
      window.clearInterval(interval);
    };
  }, [tabId]);

  useEffect(() => {
    if (HAS_CHROME_RUNTIME) {
      return;
    }

    const updateMock = () => {
      mockTickRef.current += 1;
      setState(buildMockState(uxEnabled, mockTickRef.current));
    };

    updateMock();
    const interval = window.setInterval(updateMock, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
    };
  }, [uxEnabled]);

  useEffect(() => {
    const pcs = state?.pcs ?? [];
    if (pcs.length === 0) {
      setSelectedPcId(undefined);
      return;
    }

    const exists = pcs.some((pc) => pc.pcId === selectedPcId);
    if (!exists) {
      setSelectedPcId(state?.worstPcId ?? pcs[0].pcId);
    }
  }, [state, selectedPcId]);

  const pcs = state?.pcs ?? [];

  const selectedPc = useMemo(() => {
    if (pcs.length === 0) {
      return undefined;
    }
    return pcs.find((pc) => pc.pcId === selectedPcId) ?? pcs[0];
  }, [pcs, selectedPcId]);

  const cwpiComponents = useMemo(() => {
    if (!selectedPc) {
      return [];
    }
    const norms = normalizeMetrics({
      rttMs: selectedPc.rttMs,
      jitterMs: selectedPc.jitterMs,
      lossRate: selectedPc.lossRate,
      bitrateBps: selectedPc.bitrateBps
    });
    return [
      {
        label: 'RTT',
        raw: formatMs(selectedPc.rttMs),
        norm: norms.rttNorm,
        weight: CWPI_CONFIG.weights.rtt
      },
      {
        label: 'Jitter',
        raw: formatMs(selectedPc.jitterMs),
        norm: norms.jitterNorm,
        weight: CWPI_CONFIG.weights.jitter
      },
      {
        label: 'Loss',
        raw: formatLoss(selectedPc.lossRate),
        norm: norms.lossNorm,
        weight: CWPI_CONFIG.weights.loss
      },
      {
        label: 'Bitrate',
        raw: formatBitrate(selectedPc.bitrateBps),
        norm: norms.bitrateNorm,
        weight: CWPI_CONFIG.weights.bitrate
      }
    ];
  }, [selectedPc]);

  const handleUxToggle = async () => {
    const next = !uxEnabled;
    setUxEnabled(next);
    if (!HAS_CHROME_RUNTIME) {
      setState(buildMockState(next, mockTickRef.current));
      return;
    }
    const message: SetUxMessage = {
      type: 'CWPI_SET_UX',
      version: MESSAGE_VERSION,
      enabled: next
    };
    await chrome.runtime.sendMessage(message);
  };

  const labelPcId = (pcId: string) => {
    const suffix = pcId.slice(-6);
    return `PC ${suffix}`;
  };

  return (
    <div className="app">
      <header className="header">
        <div>
          <div className="title">CWPI Monitor</div>
          <div className="subtitle">WebRTC live quality</div>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={uxEnabled} onChange={handleUxToggle} />
          <span className="slider" />
          <span className="toggle-label">Учитывать пользовательский опыт</span>
        </label>
      </header>

      {pcs.length === 0 ? (
        <div className="empty">
          <div className="empty-title">Нет активных RTCPeerConnection</div>
          <div className="empty-sub">Запусти WebRTC звонок и открой popup снова.</div>
        </div>
      ) : (
        <main className="main">
          <section className="score-card">
            <div className="score">
              <div className="score-value">{formatCwpi(selectedPc?.cwpiBase)}</div>
              <div className={verdictClass(selectedPc?.verdict)}>
                {selectedPc?.verdict ?? '—'}
              </div>
            </div>
            {uxEnabled && (
              <div className="experience">
                <div className="experience-label">CWPI experience</div>
                <div className="experience-value">
                  {formatCwpi(selectedPc?.cwpiExperience)}
                </div>
                <div className="experience-note">Фризов за окно: {selectedPc?.freezeCount ?? 0}</div>
              </div>
            )}
          </section>

          <section className="row">
            <label className="pc-label">PeerConnection</label>
            <select
              className="pc-select"
              value={selectedPc?.pcId}
              onChange={(event) => setSelectedPcId(event.target.value)}
            >
              {pcs.map((pc) => (
                <option key={pc.pcId} value={pc.pcId}>
                  {labelPcId(pc.pcId)}
                </option>
              ))}
            </select>
          </section>

          <section className="metrics">
            <div className="metric">
              <div className="metric-label">RTT</div>
              <div className="metric-value">{formatMs(selectedPc?.rttMs)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Jitter</div>
              <div className="metric-value">{formatMs(selectedPc?.jitterMs)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Loss</div>
              <div className="metric-value">{formatLoss(selectedPc?.lossRate)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Bitrate</div>
              <div className="metric-value">{formatBitrate(selectedPc?.bitrateBps)}</div>
            </div>
          </section>

          <section className="ice">
            <div className="ice-row">
              <span>ICE path</span>
              <span className="ice-value">{selectedPc?.icePath?.toUpperCase() ?? '—'}</span>
            </div>
            <div className="ice-row">
              <span>Candidate types</span>
              <span className="ice-value">
                {formatCandidateType(selectedPc?.localCandidateType)} /{' '}
                {formatCandidateType(selectedPc?.remoteCandidateType)}
              </span>
            </div>
          </section>

          <section className="components">
            <div className="components-title">CWPI components</div>
            <div className="components-grid">
              {cwpiComponents.map((component) => {
                const contribution =
                  component.norm === undefined
                    ? undefined
                    : component.norm * component.weight;
                return (
                  <div className="component" key={component.label}>
                    <div className="component-label">{component.label}</div>
                    <div className="component-row">
                      <span>Raw</span>
                      <span>{component.raw}</span>
                    </div>
                    <div className="component-row">
                      <span>Norm</span>
                      <span>{formatNorm(component.norm)}</span>
                    </div>
                    <div className="component-row">
                      <span>Weight</span>
                      <span>{component.weight.toFixed(2)}</span>
                    </div>
                    <div className="component-row">
                      <span>Contribution</span>
                      <span>{formatContribution(contribution)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
