# Telegram Photo Bundles Bot

Production-ready каркас Telegram-бота для продажи фото-подборок. Бот продаёт не отдельные фото, а готовые наборы: пользователь видит preview с водяным знаком, оплачивает подборку и получает архив или оригиналы без водяного знака.

## Архитектура

- `src/bot` — Telegraf handlers, keyboards и middleware. Здесь только Telegram UI.
- `src/modules` — бизнес-логика каталога, оплат, покупок, доставки, админки и пользователей.
- `src/repositories` — доступ к Prisma/SQLite.
- `src/services` — внешние сервисы, сейчас HTTP webhook для ЮKassa.
- `src/config` — ENV и сообщения.
- `src/utils` — логирование, ошибки, валидация, форматирование, безопасная работа с локальным storage.
- `prisma` — schema, migrations и seed.

## Быстрый старт

```bash
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate dev --name init
npm run seed
npm run dev
```

PowerShell:

```powershell
Copy-Item .env.example .env
```

Минимально заполните:

```env
BOT_TOKEN=telegram_bot_token
TELEGRAM_STARTUP_RETRY_ATTEMPTS=0
TELEGRAM_STARTUP_RETRY_INITIAL_DELAY_MS=3000
TELEGRAM_STARTUP_RETRY_TIMEOUT_MS=15000
DATABASE_URL="file:./dev.db"
TELEGRAM_ADMIN_IDS=123456789
CONTACT_USERNAME=owner_username
```

`TELEGRAM_STARTUP_RETRY_ATTEMPTS=0` означает бесконечные повторы подключения к Telegram при временных сетевых/DNS ошибках. Ошибки токена или конфликт двух запущенных ботов не маскируются.

## ЮKassa

Для реальной оплаты заполните:

```env
YOO_KASSA_SHOP_ID=
YOO_KASSA_SECRET_KEY=
YOO_KASSA_RETURN_URL=
YOO_KASSA_BRAND_NAME=AirBubbles
YOO_KASSA_RECEIPT_VAT_CODE=1
YOO_KASSA_RECEIPT_PAYMENT_MODE=full_payment
YOO_KASSA_RECEIPT_PAYMENT_SUBJECT=service
YOO_KASSA_RECEIPT_MEASURE=piece
YOO_KASSA_RECEIPT_TIMEZONE=2
YOO_KASSA_AUTO_CHECK_ENABLED=true
YOO_KASSA_AUTO_CHECK_INTERVAL_MS=10000
YOO_KASSA_AUTO_CHECK_BATCH_SIZE=20
YOO_KASSA_DELIVERY_RETRY_LIMIT=5
YOO_KASSA_WEBHOOK_ENABLED=false
YOO_KASSA_WEBHOOK_PORT=3000
YOO_KASSA_WEBHOOK_PATH=/webhooks/yookassa
```

`YOO_KASSA_RETURN_URL` можно оставить пустым: при запуске бот подставит ссылку на себя в Telegram и добавит к ней payload платежа. Пользователь может вернуться из ЮKassa в бот, но ручная проверка не нужна: фоновый монитор сам сверяет незавершённые платежи через API ЮKassa.

`YOO_KASSA_BRAND_NAME` попадает в описание платежа, позицию чека и metadata платежа. По умолчанию используется `AirBubbles`.

Для магазинов с фискализацией бот перед созданием первого платежа просит у покупателя email для чека, сохраняет его в профиле и передаёт в ЮKassa объект `receipt`. По умолчанию чек формируется как услуга без НДС: `vat_code=1`, `payment_subject=service`, `payment_mode=full_payment`.

Webhook для ЮKassa не обязателен. Если нужен автоматический прием уведомлений без ручной проверки в боте, включите:

```env
YOO_KASSA_WEBHOOK_ENABLED=true
```

Webhook URL для ЮKassa: `https://your-domain.example/webhooks/yookassa`.
В production поставьте reverse proxy с HTTPS перед локальным webhook-сервером.

Как работает оплата:

1. Пользователь открывает подборку и нажимает «Купить подборку».
2. Бот проверяет, не куплена ли подборка уже. Если куплена, показывает кнопку повторного скачивания.
3. Если email для чека ещё не сохранён, бот просит покупателя отправить его сообщением.
4. Если есть незавершённый платёж по этой подборке, бот переиспользует его ссылку.
5. Если платежа нет, бот создаёт платёж в ЮKassa вместе с `receipt` и сохраняет `Payment`: внутренний `id`, `externalId` ЮKassa, `userId`, `categoryId`, `bundleId`, сумму и статус.
6. Фоновый монитор без участия пользователя запрашивает актуальный статус платежа в ЮKassa.
   Неизменившиеся `PENDING`-платежи пишутся только в `debug`, а старые неоплаченные счета проверяются реже, чтобы production-логи не забивались одинаковыми строками.
7. Перед выдачей бот строго сверяет `externalId`, сумму, валюту и metadata платежа с внутренним заказом.
8. Только статус `SUCCEEDED` создаёт или восстанавливает `Purchase`. Повторно обработанный платёж не считается новой покупкой.
9. После новой успешной оплаты бот автоматически отправляет архив или оригиналы без водяного знака.

## Доставка после оплаты

До оплаты бот показывает только `previewFileIds` — фото с водяным знаком.

После оплаты бот использует такую логику:

1. Если у подборки есть `deliveryArchiveFileId`, отправляется архив.
2. Если архива нет, отправляются все фото из `deliveryPhotoFileIds`.

Также сохранена поддержка локального архива:

- `TELEGRAM_FILE_ID` — архив уже загружен в Telegram, бот отправляет `file_id`.
- `LOCAL_PATH` — бот отправляет локальный файл из `LOCAL_STORAGE_PATH`.

В админке можно отправить архив документом или указать:

```text
local:archive.zip
```

Файл должен лежать внутри `LOCAL_STORAGE_PATH`.

## Админка

Админы задаются через `TELEGRAM_ADMIN_IDS` через запятую.

- `/admin` — открыть админ-меню.
- Добавить категорию.
- Добавить подборку в категорию.
- Изменить название, описание и цену подборки.
- Добавить preview file_id.
- Добавить архив для выдачи.
- Включить или выключить подборку.
- Просмотреть последние оплаты и покупки.

Новые подборки в админке создаются выключенными. Импортные подборки включаются значением `isActive`.

## Seed-данные

Seed создаёт стартовые категории и реальные подборки из `src/config/catalog.js`:

- children
- adults
- discharge
- feb14
- feb23_mar8
- school

Каждая подборка привязывается по `id`/`slug` и `categoryKey`. До оплаты в каталоге показываются только `previewFileIds` с лого, после оплаты отправляются только `deliveryPhotoFileIds` без лого.

Реальные подборки можно переимпортировать командой:

```bash
npm run import:bundles -- ./data/catalogSeed.js
```

После seed/import проверьте каталог командой:

```bash
npm run validate:catalog
```

Проверка сверяет 8 ожидаемых подборок, актуальные цены из `src/config/catalog.js`, `isActive = true`, непустые `previewFileIds` и `deliveryPhotoFileIds`, отсутствие пересечений между preview и delivery, а также точное совпадение БД с каталогом.

Чтобы проверить, что Telegram принимает `file_id` именно для текущего бота:

```bash
npm run verify:telegram-files
```

Если Telegram пишет `wrong remote file identifier specified`, такой `file_id` нужно получить заново через этого же бота.

Для следующих подборок добавьте объект в `catalog` по той же структуре:

```js
{
  id: 'new_bundle_slug',
  categoryKey: 'children',
  title: 'Название подборки',
  priceRub: 990,
  deliveryArchiveFileId: null,
  isActive: true,
  previewFileIds: [
    'file_id_фото_с_лого'
  ],
  deliveryPhotoFileIds: [
    'file_id_фото_без_лого'
  ]
}
```

Обязательные проверки:

- `previewFileIds` непустой и содержит только preview с водяным знаком.
- `deliveryPhotoFileIds` непустой и содержит только оригиналы без водяного знака.
- `deliveryArchiveFileId` оставляйте `null`, пока нет архива.
- Когда появится архив, заполните `deliveryArchiveFileId`; бот будет отправлять архив вместо отдельных фото.

## Production TODO

- Заполнить реальные `BOT_TOKEN`, контакты и `YOO_KASSA_*` ENV.
- Если нужен webhook ЮKassa, включить `YOO_KASSA_WEBHOOK_ENABLED=true` и настроить HTTPS с публичным URL.
- Загрузить preview только с водяными знаками.
- Загрузить оригиналы без водяного знака и импортировать их как `deliveryPhotoFileIds`.
- Когда появится архив, добавить его как `deliveryArchiveFileId`.
- Настроить backup SQLite или перейти на PostgreSQL при росте нагрузки.
