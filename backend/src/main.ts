import 'reflect-metadata';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

function isAllowedCorsOrigin(origin: string): boolean {
  if (origin.startsWith('chrome-extension://')) {
    return true;
  }
  if (/^http:\/\/localhost(?::\d+)?$/.test(origin)) {
    return true;
  }
  if (/^http:\/\/127\.0\.0\.1(?::\d+)?$/.test(origin)) {
    return true;
  }
  return false;
}

async function bootstrap() {
  const databasePath = process.env.DATABASE_PATH || 'data/webrtc_metrics.sqlite';
  mkdirSync(dirname(databasePath), { recursive: true });
  process.env.DATABASE_PATH = databasePath;

  const app = await NestFactory.create(AppModule, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || isAllowedCorsOrigin(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS origin denied: ${origin}`), false);
      }
    }
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidUnknownValues: false
    })
  );

  await app.listen(Number(process.env.PORT) || 3001);
}

void bootstrap();
