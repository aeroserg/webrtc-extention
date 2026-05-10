import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { MetricSampleEntity } from './metric.entity';

@Entity({ name: 'runs' })
export class RunEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column('text', { name: 'scenario_id' })
  scenario_id!: string;

  @Column('integer', { name: 'run_id' })
  run_id!: number;

  @Column('text', { nullable: true })
  platform?: string;

  @Column('text', { nullable: true })
  browser?: string;

  @Column('text', { name: 'started_at' })
  started_at!: string;

  @Column('text', { name: 'ended_at', nullable: true })
  ended_at?: string;

  @Column('text')
  status!: string;

  @OneToMany(() => MetricSampleEntity, (sample) => sample.run)
  samples!: MetricSampleEntity[];
}
