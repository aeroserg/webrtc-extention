import { Type } from 'class-transformer';
import { IsInt } from 'class-validator';

export class FinishRunDto {
  @Type(() => Number)
  @IsInt()
  run_db_id!: number;
}
