import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  ValidateNested
} from 'class-validator';
import { MetricSampleDto } from './metric-sample.dto';

class MetaDto {
  @IsString()
  icePath!: string;

  @IsOptional()
  @IsString()
  localCandidateType?: string;

  @IsOptional()
  @IsString()
  remoteCandidateType?: string;
}

export class IngestMetricsDto {
  @IsOptional()
  @IsInt()
  timestamp?: number;

  @IsInt()
  tabId!: number;

  @IsString()
  pcId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MetricSampleDto)
  metrics!: MetricSampleDto[];

  @ValidateNested()
  @Type(() => MetaDto)
  meta!: MetaDto;
}
