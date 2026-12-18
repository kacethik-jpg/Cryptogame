# Кротомайнер

Долгая тапалка для Telegram Mini App. Игрок копает шахту через 15 слоёв земли, а монеты 10 декабря 2027 станут токеном $KROT в сети TON.

**В Telegram:** бот @krotcoinbot (Crypto Mole), игра — https://krotcoin.kacethik.workers.dev/. Сервер и бот описаны в `bot/README.md`.

## Что в архиве

| Путь | Что это |
|---|---|
| `index.html`, `img/`, `lang/` | Готовая игра (версия для превью, без сервера) |
| `src/template.html` | Исходник игры: разметка, стили и весь код |
| `src/ru.json` | Русские тексты, по ним сверяются остальные 26 языков в `lang/` |
| `src/mole.svg`, `src/scene.js` | Крот и генератор фонов слоёв |
| `build.py` | Собирает `index.html` из `src/`: `python build.py`. С `--tg` — ещё и версию для Telegram в `bot/public/` |
| `vendor/` | TON Connect UI 6.2.1 для подключения кошелька (Apache-2.0) |
| `check_lang.py` | Проверяет, что во всех языках есть все строки и подстановки: `python check_lang.py` |
| `bot/` | Бот и сервер на Cloudflare Workers + D1, инструкция в `bot/README.md` |

## Как менять

1. Правь `src/template.html` или `src/ru.json`.
2. Если добавил строку в `ru.json`, добавь её во все файлы `lang/*.json`, потом запусти `check_lang.py`.
3. Запусти `python build.py`. Он пересоберёт `index.html`.
4. Чтобы обновить игру в Telegram: `python build.py --tg`, потом в папке `bot` — `wrangler deploy`.

## Настройки в коде

- `CFG` в начале скрипта: адрес сервера (`API`), имя бота (`BOT`) и блок рекламы Adsgram (`ADS`). Для Telegram их подставляет `build.py --tg` из `TG`. Если `API` пустой, игра работает без сервера: друзья и соперники в лиге показываются как демо, а покупки за Stars выдаются кнопкой «Выдать для проверки». Если `ADS` пустой, вместо рекламы идёт демо-ролик.
- `COST_UP`, `PROFIT_UP`, `LAYERS`, `CARDS`: экономика. Она подобрана симуляцией: самый активный игрок доходит до ядра Земли примерно за 11 месяцев. Если меняешь эти числа, поменяй их и в `bot/worker.js`, иначе сервер будет считать честную игру накруткой.
- `RATE`, `PRICES`: курс очков к $KROT и варианты цены в обменнике.
- `ROAD`, `AIRDROP`, `SNAP`: даты дорожной карты, аирдропа и снапшота.

3D-иконки взяты из Microsoft Fluent Emoji (лицензия MIT, файл `img/LICENSE-fluentui-emoji.txt`).
