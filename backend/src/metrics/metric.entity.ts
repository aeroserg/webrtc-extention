import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'metrics' })
export class MetricEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column('integer')
  timestamp!: number;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @Column('integer')
  tabId!: number;

  @Column('text')
  pcId!: string;

  @Column('text')
  type!: string;

  @Column('real')
  value!: number;

  @Column('text')
  icePath!: string;

  @Column('text', { nullable: true })
  localCandidateType?: string;

  @Column('text', { nullable: true })
  remoteCandidateType?: string;
}
