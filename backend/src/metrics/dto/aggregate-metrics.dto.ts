import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, IsString } from 'class-validator';

export class AggregateMetricsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  from?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  to?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  types?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  tabId?: number;

  @IsOptional()
  @IsString()
  pcId?: string;

  @IsOptional()
  @IsArray()
  @IsIn(['type', 'pcId', 'tabId'], { each: true })
  groupBy?: Array<'type' | 'pcId' | 'tabId'>;
}
