# CWPI WebRTC Monitor (Chrome Extension)

## Установка и запуск

1. Установить зависимости:
   ```bash
   npm i
   ```
2. Собрать расширение:
   ```bash
   npm run build
   ```
3. Открыть `chrome://extensions` и включить **Developer mode**.
4. Нажать **Load unpacked** и выбрать папку `extention/dist`.

## Как использовать

1. Открыть страницу с WebRTC (например, гугл мит или яндекс телемост).
2. Открыть popup расширения - данные начнут обновляться.
3. Если соединение уже создано до установки/обновления расширения, обновить страницу и зайти в звонок снова.

## Dev в Docker

Это только dev-сервер для UI (popup). Само расширение всё равно грузится из `dist`.

1. Запустить контейнер:
   ```bash
   docker compose up --build
   ```
2. Открыть UI по адресу `http://localhost:5173/src/popup/`.

## Где смотреть логи

- `chrome://extensions` → карточка расширения → **Service worker** → **Inspect**.

## Обновление

1. `npm run build`
2. `chrome://extensions` → **Reload** на карточке расширения
3. Перезагрузи вкладку со звонком
