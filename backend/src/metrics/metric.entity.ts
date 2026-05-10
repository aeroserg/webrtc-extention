import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn
} from 'typeorm';
import { RunEntity } from './run.entity';

@Entity({ name: 'metric_samples' })
export class MetricSampleEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column('integer', { name: 'run_db_id' })
  run_db_id!: number;

  @Column('text', { name: 'scenario_id' })
  scenario_id!: string;

  @Column('integer', { name: 'run_id' })
  run_id!: number;

  @Column('integer', { name: 'timestamp_ms' })
  timestamp_ms!: number;

  @Column('real', { name: 'timestamp_s' })
  timestamp_s!: number;

  @Column('text', { name: 'peer_connection_id', nullable: true })
  peer_connection_id?: string;

  @Column('real', { name: 'rtt_ms', nullable: true })
  rtt_ms?: number;

  @Column('real', { name: 'jitter_ms', nullable: true })
  jitter_ms?: number;

  @Column('real', { name: 'packet_loss_rate', nullable: true })
  packet_loss_rate?: number;

  @Column('real', { name: 'bitrate_mbps', nullable: true })
  bitrate_mbps?: number;

  @Column('real', { name: 'cwpi_base', nullable: true })
  cwpi_base?: number;

  @Column('text', { nullable: true })
  verdict?: string;

  @Column('text', { name: 'ice_path', nullable: true })
  ice_path?: string;

  @Column('text', { name: 'candidate_type', nullable: true })
  candidate_type?: string;

  @CreateDateColumn({ type: 'text', name: 'created_at' })
  created_at!: string;

  @ManyToOne(() => RunEntity, (run) => run.samples, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'run_db_id' })
  run!: RunEntity;
}
