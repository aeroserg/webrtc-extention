import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MetricEntity } from './metric.entity';
import { IngestMetricsDto } from './dto/ingest-metrics.dto';
import { AggregateMetricsDto } from './dto/aggregate-metrics.dto';

@Injectable()
export class MetricsService {
  constructor(
    @InjectRepository(MetricEntity)
    private readonly metricRepo: Repository<MetricEntity>
  ) {}

  async ingest(payload: IngestMetricsDto) {
    const baseTimestamp = payload.timestamp ?? Date.now();
    const entities = payload.metrics.map((metric) => {
      return this.metricRepo.create({
        timestamp: metric.timestamp ?? baseTimestamp,
        tabId: metric.tabId ?? payload.tabId,
        pcId: metric.pcId ?? payload.pcId,
        type: metric.type,
        value: metric.value,
        icePath: payload.meta.icePath,
        localCandidateType: payload.meta.localCandidateType,
        remoteCandidateType: payload.meta.remoteCandidateType
      });
    });

    if (entities.length === 0) {
      return { inserted: 0 };
    }

    await this.metricRepo.save(entities);
    return { inserted: entities.length };
  }

  async aggregate(query: AggregateMetricsDto) {
    const groupBy = query.groupBy && query.groupBy.length > 0 ? query.groupBy : ['type'];
    const qb = this.metricRepo.createQueryBuilder('m');

    if (groupBy.includes('type')) {
      qb.addSelect('m.type', 'type');
      qb.addGroupBy('m.type');
    }
    if (groupBy.includes('pcId')) {
      qb.addSelect('m.pcId', 'pcId');
      qb.addGroupBy('m.pcId');
    }
    if (groupBy.includes('tabId')) {
      qb.addSelect('m.tabId', 'tabId');
      qb.addGroupBy('m.tabId');
    }

    qb.addSelect('AVG(m.value)', 'avg')
      .addSelect('MIN(m.value)', 'min')
      .addSelect('MAX(m.value)', 'max')
      .addSelect('COUNT(1)', 'count');

    if (query.types && query.types.length > 0) {
      qb.andWhere('m.type IN (:...types)', { types: query.types });
    }
    if (typeof query.from === 'number') {
      qb.andWhere('m.timestamp >= :from', { from: query.from });
    }
    if (typeof query.to === 'number') {
      qb.andWhere('m.timestamp <= :to', { to: query.to });
    }
    if (typeof query.tabId === 'number') {
      qb.andWhere('m.tabId = :tabId', { tabId: query.tabId });
    }
    if (query.pcId) {
      qb.andWhere('m.pcId = :pcId', { pcId: query.pcId });
    }

    const rows = await qb.getRawMany<{
      type?: string;
      pcId?: string;
      tabId?: number;
      avg: string;
      min: string;
      max: string;
      count: string;
    }>();

    return {
      from: query.from ?? null,
      to: query.to ?? null,
      groupBy,
      rows: rows.map((row) => ({
        type: row.type,
        pcId: row.pcId,
        tabId: row.tabId,
        avg: Number(row.avg),
        min: Number(row.min),
        max: Number(row.max),
        count: Number(row.count)
      }))
    };
  }
}
