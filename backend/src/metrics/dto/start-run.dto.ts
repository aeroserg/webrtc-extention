import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class StartRunDto {
  @IsString()
  scenario_id!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  run_id!: number;

  @IsOptional()
  @IsString()
  platform?: string;

  @IsOptional()
  @IsString()
  browser?: string;
}
