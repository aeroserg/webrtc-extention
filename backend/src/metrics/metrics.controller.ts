import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AggregateMetricsDto } from './dto/aggregate-metrics.dto';
import { IngestMetricsDto } from './dto/ingest-metrics.dto';
import { MetricsService } from './metrics.service';

@Controller('metrics')
@UseGuards(JwtAuthGuard)
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Post('ingest')
  ingest(@Body() payload: IngestMetricsDto) {
    return this.metricsService.ingest(payload);
  }

  @Post('aggregate')
  aggregate(@Body() query: AggregateMetricsDto) {
    return this.metricsService.aggregate(query);
  }
}
