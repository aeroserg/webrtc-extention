import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MetricsModule } from './metrics/metrics.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: process.env.DATABASE_PATH || 'data/webrtc_metrics.sqlite',
      entities: [__dirname + '/**/*.entity.{ts,js}'],
      synchronize: true
    }),
    MetricsModule
  ]
})
export class AppModule {}
