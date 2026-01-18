import { IsInt, IsNumber, IsOptional, IsString } from 'class-validator';

export class MetricSampleDto {
  @IsInt()
  timestamp!: number;

  @IsString()
  type!: string;

  @IsNumber()
  value!: number;

  @IsOptional()
  @IsInt()
  tabId?: number;

  @IsOptional()
  @IsString()
  pcId?: string;
}
