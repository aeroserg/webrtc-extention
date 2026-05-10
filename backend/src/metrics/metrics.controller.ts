import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { FinishRunDto } from './dto/finish-run.dto';
import { IngestSampleDto } from './dto/ingest-sample.dto';
import { StartRunDto } from './dto/start-run.dto';
import { MetricsService } from './metrics.service';

@Controller()
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Post('runs/start')
  startRun(@Body() payload: StartRunDto) {
    return this.metricsService.startRun(payload);
  }

  @Post('metrics/ingest')
  ingest(@Body() payload: IngestSampleDto) {
    return this.metricsService.ingest(payload);
  }

  @Post('runs/finish')
  finishRun(@Body() payload: FinishRunDto) {
    return this.metricsService.finishRun(payload);
  }

  @Get('runs/:runDbId/export')
  exportRun(@Param('runDbId', ParseIntPipe) runDbId: number) {
    return this.metricsService.exportRun(runDbId);
  }

  @Get('experiments/export')
  exportExperiments() {
    return this.metricsService.exportExperiments();
  }
}
