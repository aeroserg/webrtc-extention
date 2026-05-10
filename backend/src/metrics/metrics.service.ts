import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MetricSampleEntity } from './metric.entity';
import { RunEntity } from './run.entity';
import { FinishRunDto } from './dto/finish-run.dto';
import { IngestSampleDto } from './dto/ingest-sample.dto';
import { StartRunDto } from './dto/start-run.dto';

@Injectable()
export class MetricsService {
  constructor(
    @InjectRepository(RunEntity)
    private readonly runRepo: Repository<RunEntity>,
    @InjectRepository(MetricSampleEntity)
    private readonly sampleRepo: Repository<MetricSampleEntity>
  ) {}

  async startRun(payload: StartRunDto) {
    const started_at = new Date().toISOString();

    const run = this.runRepo.create({
      scenario_id: payload.scenario_id,
      run_id: payload.run_id,
      platform: payload.platform,
      browser: payload.browser,
      started_at,
      status: 'running'
    });

    const saved = await this.runRepo.save(run);

    return {
      run_db_id: saved.id,
      scenario_id: saved.scenario_id,
      run_id: saved.run_id,
      started_at: saved.started_at
    };
  }

  async ingest(payload: IngestSampleDto) {
    const run = await this.runRepo.findOne({ where: { id: payload.run_db_id } });
    if (!run) {
      throw new NotFoundException(`Run ${payload.run_db_id} not found`);
    }

    const sample = this.sampleRepo.create({
      run_db_id: payload.run_db_id,
      scenario_id: payload.scenario_id,
      run_id: payload.run_id,
      timestamp_ms: payload.timestamp_ms,
      timestamp_s: payload.timestamp_s,
      peer_connection_id: payload.peer_connection_id,
      rtt_ms: payload.rtt_ms,
      jitter_ms: payload.jitter_ms,
      packet_loss_rate: payload.packet_loss_rate,
      bitrate_mbps: payload.bitrate_mbps,
      cwpi_base: payload.cwpi_base,
      verdict: payload.verdict,
      ice_path: payload.ice_path,
      candidate_type: payload.candidate_type
    });

    await this.sampleRepo.save(sample);

    return { ok: true };
  }

  async finishRun(payload: FinishRunDto) {
    const run = await this.runRepo.findOne({ where: { id: payload.run_db_id } });
    if (!run) {
      throw new NotFoundException(`Run ${payload.run_db_id} not found`);
    }

    const ended_at = new Date().toISOString();
    run.ended_at = ended_at;
    run.status = 'finished';

    await this.runRepo.save(run);

    return {
      ok: true,
      run_db_id: run.id,
      ended_at
    };
  }

  async exportRun(runDbId: number) {
    const run = await this.runRepo.findOne({ where: { id: runDbId } });
    if (!run) {
      throw new NotFoundException(`Run ${runDbId} not found`);
    }

    const samples = await this.sampleRepo.find({
      where: { run_db_id: runDbId },
      order: { timestamp_s: 'ASC', id: 'ASC' }
    });

    return {
      run: {
        run_db_id: run.id,
        scenario_id: run.scenario_id,
        run_id: run.run_id,
        platform: run.platform ?? null,
        browser: run.browser ?? null,
        started_at: run.started_at,
        ended_at: run.ended_at ?? null,
        status: run.status
      },
      samples: samples.map((sample) => ({
        scenario_id: sample.scenario_id,
        run_id: sample.run_id,
        timestamp_s: sample.timestamp_s,
        RTT_ms: sample.rtt_ms ?? null,
        jitter_ms: sample.jitter_ms ?? null,
        packet_loss_rate: sample.packet_loss_rate ?? null,
        bitrate_mbps: sample.bitrate_mbps ?? null,
        CWPI_base: sample.cwpi_base ?? null,
        verdict: sample.verdict ?? null
      }))
    };
  }

  async exportExperiments() {
    const samples = await this.sampleRepo.find({
      order: { scenario_id: 'ASC', run_id: 'ASC', timestamp_s: 'ASC', id: 'ASC' }
    });

    return {
      samples: samples.map((sample) => ({
        scenario_id: sample.scenario_id,
        run_id: sample.run_id,
        timestamp_s: sample.timestamp_s,
        RTT_ms: sample.rtt_ms ?? null,
        jitter_ms: sample.jitter_ms ?? null,
        packet_loss_rate: sample.packet_loss_rate ?? null,
        bitrate_mbps: sample.bitrate_mbps ?? null,
        CWPI_base: sample.cwpi_base ?? null,
        verdict: sample.verdict ?? null
      }))
    };
  }
}
