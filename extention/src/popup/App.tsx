import { useEffect, useMemo, useRef, useState } from 'react';
import { CWPI_CONFIG, normalizeMetrics } from '../shared/cwpi';
import {
  MESSAGE_VERSION,
  type ExperimentConfig,
  type ExperimentState,
  type GetStateMessage,
  type PcSummary,
  type SetUxMessage,
  type StateResponse
} from '../shared/types';

const POLL_INTERVAL_MS = 1000;
const HAS_CHROME_RUNTIME =
  typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage) && Boolean(chrome.tabs?.query);
const MOCK_PC_ID = 'pc-mock-1';
const SCENARIOS = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'] as const;

type PopupMode = 'monitor' | 'experiment';

type FormState = {
  scenarioId: string;
  runId: number;
  platform: string;
  browser: string;
  backendUrl: string;
};

const DEFAULT_FORM: FormState = {
  scenarioId: 'S0',
  runId: 1,
  platform: 'Google Meet',
  browser: 'Chrome',
  backendUrl: 'http://localhost:3001'
};

type StartStopResult = {
  ok: boolean;
  error?: string;
  state?: ExperimentState;
};

function formatCwpi(value?: number): string {
  return value === undefined ? '—' : value.toFixed(2);
}

function formatSeconds(totalSeconds?: number): string {
  if (typeof totalSeconds !== 'number') {
    return '—';
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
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
  const [mode, setMode] = useState<PopupMode>('monitor');
  const [state, setState] = useState<StateResponse | null>(null);
  const [selectedPcId, setSelectedPcId] = useState<string | undefined>(undefined);
  const [uxEnabled, setUxEnabled] = useState(false);

  const [experimentState, setExperimentState] = useState<ExperimentState | null>(null);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [isBusy, setIsBusy] = useState(false);
  const [formInitialized, setFormInitialized] = useState(false);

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
        const [metricsResponse, expResponse] = await Promise.all([
          chrome.runtime.sendMessage(message) as Promise<StateResponse>,
          chrome.runtime.sendMessage({
            type: 'CWPI_EXPERIMENT_GET_STATE',
            version: MESSAGE_VERSION
          }) as Promise<ExperimentState>
        ]);

        if (!mounted) {
          return;
        }

        setState(metricsResponse);
        setUxEnabled(metricsResponse.uxEnabled);
        setExperimentState(expResponse);

        if (!formInitialized) {
          setForm({
            scenarioId: expResponse.config.scenarioId,
            runId: expResponse.config.runId,
            platform: expResponse.config.platform,
            browser: expResponse.config.browser,
            backendUrl: expResponse.config.backendUrl
          });
          setFormInitialized(true);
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
  }, [tabId, formInitialized]);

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

  const applyConfig = async (next: FormState): Promise<void> => {
    if (!HAS_CHROME_RUNTIME) {
      return;
    }

    const payload: ExperimentConfig = {
      scenarioId: next.scenarioId,
      runId: Math.min(3, Math.max(1, Math.round(next.runId))),
      platform: next.platform.trim() || 'Google Meet',
      browser: next.browser.trim() || 'Chrome',
      backendUrl: next.backendUrl.trim() || 'http://localhost:3001'
    };

    const response = (await chrome.runtime.sendMessage({
      type: 'CWPI_EXPERIMENT_UPDATE_CONFIG',
      version: MESSAGE_VERSION,
      config: payload
    })) as { ok: boolean; state?: ExperimentState };

    if (response.state) {
      setExperimentState(response.state);
    }

    setForm({
      scenarioId: payload.scenarioId,
      runId: payload.runId,
      platform: payload.platform,
      browser: payload.browser,
      backendUrl: payload.backendUrl
    });
  };

  const handleStart = async () => {
    if (!HAS_CHROME_RUNTIME || tabId === null) {
      return;
    }
    setIsBusy(true);
    try {
      await applyConfig(form);
      const result = (await chrome.runtime.sendMessage({
        type: 'CWPI_EXPERIMENT_START',
        version: MESSAGE_VERSION,
        tabId
      })) as StartStopResult;
      if (result.state) {
        setExperimentState(result.state);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleStop = async () => {
    if (!HAS_CHROME_RUNTIME) {
      return;
    }
    setIsBusy(true);
    try {
      const result = (await chrome.runtime.sendMessage({
        type: 'CWPI_EXPERIMENT_STOP',
        version: MESSAGE_VERSION
      })) as StartStopResult;
      if (result.state) {
        setExperimentState(result.state);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleExport = async () => {
    const runDbId = experimentState?.runDbId;
    if (!runDbId) {
      return;
    }

    const backendUrl = form.backendUrl.trim() || 'http://localhost:3001';
    const url = `${backendUrl.replace(/\/+$/, '')}/runs/${runDbId}/export`;

    if (HAS_CHROME_RUNTIME && chrome.tabs?.create) {
      await chrome.tabs.create({ url });
      return;
    }

    window.open(url, '_blank');
  };

  const labelPcId = (pcId: string) => {
    const suffix = pcId.slice(-6);
    return `PC ${suffix}`;
  };

  const status = experimentState?.status ?? 'idle';
  const stopButtonLabel = status === 'running' ? 'Stop run' : status === 'stopped' ? 'Stopped' : 'Stop run';

  return (
    <div className="app">
      <div className="mode-switch">
        <button
          className={mode === 'monitor' ? 'mode-btn active' : 'mode-btn'}
          onClick={() => setMode('monitor')}
        >
          Monitor
        </button>
        <button
          className={mode === 'experiment' ? 'mode-btn active' : 'mode-btn'}
          onClick={() => setMode('experiment')}
        >
          Experiment
        </button>
      </div>

      {mode === 'monitor' ? (
        <>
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
                    <div className="experience-value">{formatCwpi(selectedPc?.cwpiExperience)}</div>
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
                      component.norm === undefined ? undefined : component.norm * component.weight;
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
        </>
      ) : (
        <>
          <header className="header">
            <div>
              <div className="title">CWPI Experiment</div>
              <div className="subtitle">Runs S0-S5 and JSON export</div>
            </div>
          </header>

          <div className="exp-section">
            <label className="exp-label" htmlFor="scenario">
              scenario_id
            </label>
            <select
              id="scenario"
              value={form.scenarioId}
              onChange={(event) => setForm((prev) => ({ ...prev, scenarioId: event.target.value }))}
            >
              {SCENARIOS.map((scenario) => (
                <option key={scenario} value={scenario}>
                  {scenario}
                </option>
              ))}
            </select>

            <label className="exp-label" htmlFor="run-id">
              run_id (1-3)
            </label>
            <input
              id="run-id"
              type="number"
              min={1}
              max={3}
              value={form.runId}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, runId: Number(event.target.value) || 1 }))
              }
            />

            <label className="exp-label" htmlFor="platform">
              platform
            </label>
            <input
              id="platform"
              type="text"
              value={form.platform}
              onChange={(event) => setForm((prev) => ({ ...prev, platform: event.target.value }))}
            />

            <label className="exp-label" htmlFor="backend-url">
              backend_url
            </label>
            <input
              id="backend-url"
              type="text"
              value={form.backendUrl}
              onChange={(event) => setForm((prev) => ({ ...prev, backendUrl: event.target.value }))}
            />
          </div>

          <div className="exp-actions">
            <button className="exp-btn" disabled={isBusy} onClick={() => void applyConfig(form)}>
              Save config
            </button>
            <button className="exp-btn" disabled={isBusy} onClick={handleStart}>
              Start run
            </button>
            <button className="exp-btn" disabled={isBusy || status !== 'running'} onClick={handleStop}>
              {stopButtonLabel}
            </button>
            <button className="exp-btn" disabled={!experimentState?.runDbId} onClick={handleExport}>
              Export run JSON
            </button>
          </div>

          <div className="exp-grid">
            <div>status</div>
            <div>{status}</div>
            <div>run_db_id</div>
            <div>{experimentState?.runDbId ?? '—'}</div>
            <div>remaining</div>
            <div>{formatSeconds(experimentState?.remainingSec)}</div>
            <div>elapsed</div>
            <div>{formatSeconds(experimentState?.elapsedSec)}</div>
            <div>samples sent</div>
            <div>{experimentState?.sampleCount ?? 0}</div>
          </div>

          {experimentState?.lastError && <div className="exp-error">{experimentState.lastError}</div>}
        </>
      )}
    </div>
  );
}
