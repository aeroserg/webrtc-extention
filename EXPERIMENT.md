# CWPI VKR Experiment Guide

1. Запустить backend:
```bash
cd backend
npm install
npm run dev
```

2. Собрать расширение:
```bash
cd extention
npm install
npm run build
```

3. Открыть Chrome Extensions.
4. Включить Developer Mode.
5. Load unpacked -> выбрать `extention/dist`.
6. Открыть Google Meet.
7. В popup выбрать `scenario_id` и `run_id`.
8. Нажать **Start run**.
9. Подождать 120 секунд.
10. Нажать **Stop run**.
11. Скачать JSON через **Export run JSON**.
12. Повторить для `S0-S5` по 3 раза.

## Формат экспорта для ВКР

`GET /runs/:run_db_id/export` и `GET /experiments/export` отдают массив `samples` в формате:

```json
{
  "samples": [
    {
      "scenario_id": "S0",
      "run_id": 1,
      "timestamp_s": 1,
      "RTT_ms": 23,
      "jitter_ms": 16,
      "packet_loss_rate": 0.0,
      "bitrate_mbps": 1.51,
      "CWPI_base": 0.81,
      "verdict": "OK"
    }
  ]
}
```
