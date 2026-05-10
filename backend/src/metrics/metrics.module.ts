import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MetricSampleEntity } from './metric.entity';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';
import { RunEntity } from './run.entity';

@Module({
  imports: [TypeOrmModule.forFeature([RunEntity, MetricSampleEntity])],
  controllers: [MetricsController],
  providers: [MetricsService]
})
export class MetricsModule {}
