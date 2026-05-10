import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class IngestSampleDto {
  @Type(() => Number)
  @IsInt()
  run_db_id!: number;

  @IsString()
  scenario_id!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  run_id!: number;

  @Type(() => Number)
  @IsInt()
  timestamp_ms!: number;

  @Type(() => Number)
  @IsNumber()
  timestamp_s!: number;

  @IsOptional()
  @IsString()
  peer_connection_id?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  rtt_ms?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  jitter_ms?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  packet_loss_rate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  bitrate_mbps?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  cwpi_base?: number;

  @IsOptional()
  @IsString()
  verdict?: string;

  @IsOptional()
  @IsString()
  ice_path?: string;

  @IsOptional()
  @IsString()
  candidate_type?: string;
}
