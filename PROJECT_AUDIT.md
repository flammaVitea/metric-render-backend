# Повний аудит проєкту Metric Render Backend

Дата аудиту: 2026-12-09

Доповнення аудиту: 2026-12-09, 22:29

Реалізація ліміту завантажень доповнена 2026-12-09:

- `GET /public/charts/:id` обмежує один успішний показ графіка на одну IP-адресу протягом години.
- IP-адреса перетворюється на SHA-256 hash перед записом у Redis-ключ.
- Відповідь кешується у Redis на 3600 секунд.
- Повторний запит повертає HTTP 429 і заголовки `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.
- У success-відповідь включено `currentLoads`, `totalLoads` і block `rateLimit`.

## 1. Резюме

Проєкт — backend на NestJS/TypeScript для керування організаціями, користувачами, дашбордами, джерелами даних і графіками. Дані зберігаються в PostgreSQL через TypeORM, для обмеження спроб входу та OTP використовуються Redis і Redis-коди відновлення пароля, а листи надсилаються через Nodemailer/MailerModule.

Компиляція коду проходить (`pnpm run build`), однак повноцінно перевірити застосунок у поточному стані неможливо: Jest не запускає 4 із 6 suite через конфлікт ESM/CommonJS, lint завершується помилкою, а production-конфігурація Docker неповна.

### Загальна оцінка

| Область | Оцінка |
|---|---|
| Архітектура NestJS | Частково хороша |
| Компіляція | Добре |
| Автоматизоване тестування | Низьке |
| Авторизація та ізоляція організацій | Прийнятне, але є критичні прогалини |
| Валідація даних | Низьке-середнє |
| База даних і міграції | Частково небезпечне ручне застосування |
| Deployment-конфігурація | Низьке |
| Спостережуваність і операційна готовність | Низьке |

## 2. Склад і архітектура

- Runtime: NestJS 12, TypeScript 6, Node.js API.
- База даних: PostgreSQL 16 через TypeORM.
- Кеш і тимчасові коди: Redis.
- Листи: MailerModule/Mailpit SMTP.
- Файли: локальна директорія `uploads/<organizationId>/`.
- Тестування: Jest 30, ts-jest, Supertest і SQLite in-memory у одному integration-тесті.
- Інфраструктура: Docker Compose для PostgreSQL, pgAdmin, Mailpit і Redis.

Основні модулі:

- `auth`: реєстрація, логін, 2FA, відновлення пароля, JWT і аудит-логи.
- `users`: статуси користувачів, ролі і видалення.
- `organizations`: отримання поточної організації.
- `dashboards`: дашборди, секції і порядок графіків.
- `charts`: метадані графіків і межі осей.
- `data-sources`: REST, CSV і Google Sheets.

## 3. Результати перевірок

### Поточний стан роботи до доповнення

Після первинного аудиту у робочій копії з’явилися незакомічені зміни для публічного перегляду графіків:

- [charts.controller.ts](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.controller.ts:79) містить `PublicChartsController`;
- [charts.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.service.ts:77) містить `findPublicOne()`;
- [data-sources.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/data-sources/data-sources.service.ts:262) містить `getPublicSourceData()`;
- [charts.module.ts](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.module.ts) реєструє публічний контролер;
- [data-sources.module.ts](/Volumes/VolumeDate01/metric-render-backend/src/data-sources/data-sources.module.ts) експортує `DataSourcesService`.

Ці зміни ще не покриті тестами і повинні розглядатися як окремий security-sensitive feature, навіть якщо задумом є embedding або share-link.

### Успішно

- `pnpm run build` завершується успішно.
- `.gitignore` приховує `.env` і артефакти збірки.
- Синхронізація TypeORM вимкнена (`synchronize: false`), тому застосунок не змінює схему БД автоматично.
- Паролі реєстрації/логіну обробляються через `bcryptjs`.
- Аутентифіковані запити повторно перевіряють користувача через БД у JWT strategy.
- Основні read/write операції для дашбордів, джерел і графіків фільтрують дані за `organizationId`.
- CSV завантаження обмежено розміром 5 МБ, імена файлів генеруються як UUID.

### Проблеми перевірок

1. `pnpm run lint`
   - Завершується з помилкою через floating promise у [auth.integration.spec.ts](/Volumes/VolumeDate01/metric-render-backend/src/auth/auth.integration.spec.ts).
   - Попередження для template literal у [account-state.ts](/Volumes/VolumeDate01/metric-render-backend/src/auth/patterns/state/account-state.ts).
   - Попередження для spread class instance у [charts.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.service.ts).

2. `pnpm exec jest --runInBand`
   - 2 із 6 suite пройшли, 11 тестів пройшли.
   - 4 suite не запустилися через помилку завантаження NestJS ESM-модулів як CommonJS.
   - Поточні налаштування `ts-jest`/NodeNext не узгоджені з ESM-поведінкою пакетів NestJS.

## 4. Критичні та високі ризики

### Критично: публічний endpoint розкриває графік і дані джерела без доступу або publish-механізму

У поточному робочому стані репозиторію додано [public-контролер](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.controller.ts:79), який не має жодного `JwtAuthGuard`, ownership-перевірки або явного прапорця публічності.

Ланцюжок витоку виглядає так:

1. [findPublicOne()](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.service.ts:77) шукає графік лише за UUID без `organizationId`.
2. Контролер отримує всі `sourceIds` графіка.
3. [findOne(sourceId)](/Volumes/VolumeDate01/metric-render-backend/src/data-sources/data-sources.service.ts:29) у публічному контексті викликається без organization scope.
4. Публічний метод завантажує CSV або Google Sheets і повертає весь набір рядків.
5. Відповідь також включає внутрішню конфігурацію джерела, `urlOrPath`, назву і видимі/ приховані поля.

У [ChartEntity](/Volumes/VolumeDate01/metric-render-backend/src/charts/chart.entity.ts) немає поля `isPublic`, public/share token або терміну публічного доступу. Тому функціонування endpoint-а фактично означає, що всі наявні графіки є публічними автоматично.

Attack scenario:

- Зловмисник може перебрати або отримати UUID графіка з frontend-посилань, логів, API або браузерного кешу.
- Запит до `GET /public/charts/:id` повертає конфігурацію та повні дані джерел іншої організації.
- Для Google Sheets бекенд виконує outbound fetch, а для CSV зчитує локальний файл.

Оцінка ризику: **CRITICAL | Confidence: 9/10**.

Рекомендації:

- Не залишати public endpoint-а у поточному вигляді.
- Або обов’язково вводити entity-полі `isPublic`, `publicToken`, `publicExpiresAt`, plus publication audit.
- Використовувати випадковий `publicToken` у URL замість звичайного UUID графіка.
- Для публічного представлення повернути allowlist без внутрішніх шляхів, ID джерел і колонок поза публічною конфігурацією.
- Перевіряти належність графіка до джерел і публічний consent на кожному запиті.
- Додати raw/row limits, fetch timeout, public cache і rate limiting.

### Критично: публічна ендпоінтна емуляція пошуку користувача

У [users.controller.ts](/Volumes/VolumeDate01/metric-render-backend/src/users/users.controller.ts) метод `GET /users?email=...` не захищений `JwtAuthGuard`.

Він повертає `id` і `email` існуючого користувача. Це дозволяє:

- здійснювати перерахування/перевірку реєстрації email;
- отримувати внутрішні ID;
- використовувати інформацію для подальших атак.

Рекомендація: прибрати endpoint або захистити ним `JwtAuthGuard` + `AdminGuard`, а пошук робити лише в межах поточної організації.

### Високо: fallback JWT secret і небезпечні production-дефолти

[auth.module.ts](/Volumes/VolumeDate01/metric-render-backend/src/auth/auth.module.ts) і [jwt.strategy.ts](/Volumes/VolumeDate01/metric-render-backend/src/auth/jwt.strategy.ts) використовують статичний fallback `metric-render-secret-key`.

Якщо `JWT_SECRET` не налаштовано, усі інстанси з типовим конфігом знають ключ підпису. Також база даних і паролі pgAdmin мають демо-дефолти в [app.module.ts](/Volumes/VolumeDate01/metric-render-backend/src/app.module.ts) та [.env.example](/Volumes/VolumeDate01/metric-render-backend/.env.example).

Рекомендації:

- у production припиняти запуск, якщо JWT_SECRET, DB_PASSWORD і PGADMIN_DEFAULT_PASSWORD відсутні;
- мінімум 32 випадкові байти для JWT secret;
- не зберігати production-секрети в compose `.env` без захищеної секрет-системи.

### Високо: CAPTCHA вимикається при відсутності секрету

У [auth.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/auth/auth.service.ts) при відсутності `CAPTCHA_SECRET_KEY` перевірка повністю пропускається.

Для production це дозволяє автоматизовану реєстрацію та спам-заявки. Функція повинна явно вимикати реєстрацію, якщо CAPTCHA-перевірка не налаштована, або вимагати fail-closed конфігурацію.

### Високо: старий JWT продовжує працювати після деактивації користувача

`JwtStrategy.validate()` перевіряє лише існування користувача і не перевіряє `status === 'ACTIVE'`.

Користувач зі статусом `PENDING` або `REJECTED`, чий JWT ще не закінчився (до 7 днів), може продовжувати робити запити. Аналогічно видалення користувача інвалідує доступ якраз через пошук у БД, але зміна статусу цього не робить.

Рекомендація: в `validate()` одразу відхиляти PENDING/REJECTED і перевіряти поточну роль/організацію.

### Високо: неможливий контроль приналежності dashboard/source в create/update chart

При створенні графіка [charts.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.service.ts) приймає довільний UUID `dashboardId` і довільні UUID у `sourceIds`, але не перевіряє, що:

- дашборд належить поточній організації;
- усі джерела належать поточній організації;
- graph створюється всередині належного дашборду.

При оновленні `dashboardId` взагалі не перевіряється. У межах одного графіка поле має організацію поточного користувача, але пов’язані сутності можуть належати іншій організації.

Рекомендація: перевіряти ownership обох сутностей у одному SQL-запиті/transaction і відмовляти в cross-tenant зв’язках.

### Високо: відсутній global DTO-validation

Контролери використовують локальний `ValidationPipe` лише для auth endpoint-ів. Решта контролерів приймає `Partial<Entity>` або довільні object shapes без глобального `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.

Це дозволяє неочікувані поля і слабко обмежує довжини, enum-и, UUID-и, JSON-структури і numeric-діапазони.

### Середньо: CSV read може читати файли поза каталогом завантажень

`readCsvData()` у [data-sources.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/data-sources/data-sources.service.ts) об’єднує `process.cwd()` із довільним `urlOrPath` і не перевіряє межу каталогу `uploads/<orgId>`.

Авторизований користувач може оновити CSV source із шляхом із `..` і спробувати прочитати інші текстові файли всередині репозиторію. Рекомендації:

- зберігати canonical path;
- перевіряти, що resolved path починається з `uploads/<orgId>/`;
- відхиляти symlink escape;
- обробляти лише `*.csv`;
- обмежити кількість рядків і розмір.

### Середньо: необмежене remote fetching для Google Sheets

Google Sheets URL строго перевіряється за доменом, проте `fetch()` не має timeout, обмеження body size або ліміту рядків. Повільна або велика таблиця може заблокувати event loop/stream і підвищити memory usage.

Також Excel/Google Sheets не перевіряються за реальними row/size лімітами.

### Середньо: CORS дозволяє будь-яке origin

У [main.ts](/Volumes/VolumeDate01/metric-render-backend/src/main.ts) встановлено `origin: true` і `credentials: true`. Це відображає Origin клієнта і дозволяє credentialed cross-origin запити за наявності valid cookie/bearer flow.

Налаштувати явний allowlist фронтенд-доменів, у production заборонити wildcard/reflected origin.

### Середньо: відсутність security headers і загального throttling

Проєкт не використовує Helmet, загальний Nest Throttler або інший рівень HTTP rate limiting.

Login і 2FA вже мають Redis ліміти, але:

- немає загального ліміту для endpoints;
- немає CAPTCHA throttle окремо від login;
- немає security headers;
- немає стандартного structured logging.

## 5. Проблеми цілісності даних і API

### Неспівпадіння міграції з entity для data sources

Міграція [20261203_add_limits_to_data_sources.sql](/Volumes/VolumeDate01/metric-render-backend/migrations/20261203_add_limits_to_data_sources.sql) додає `min_limit` і `max_limit`, але [data-source.entity.ts](/Volumes/VolumeDate01/metric-render-backend/src/data-sources/data-source.entity.ts) не описує ці поля.

Результат: дані в БД існують, але TypeORM API не може коректно читати чи оновлювати їх як типізовані поля.

### Dashboard layout та reorder приймають довільний JSON

[dashboards.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/dashboards/dashboards.service.ts) записує layout через `as any`, не перевіряючи UUID графіків, числовий `span` або належність графіків поточному dashboard/organization.

Рекомендується окремий DTO з:

- UUID для кожного ID;
- numeric span у допустимому діапазоні;
- перевіркою `chart.dashboardId === dashboard.id`;
- перевіркою `chart.organizationId === dashboard.organizationId`.

### Chart input має слабку валідацію

[charts.service.ts](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.service.ts) перевіряє UUID окремих полів, але не перевіряє:

- допустимий тип графіка;
- колір у форматі hex/rgb;
- refreshInterval у допустимому діапазоні;
- зв’язок minLimit/maxLimit;
- довжину title і section;
- належність dashboard/source.

Invalid numeric limit перетворюється на `null`, що приховує помилку замість повернення 400.

## 6. Авторизація і ролі

Ролі: `ADMIN`, `INTEGRATOR`, `ANALYST`, `MANAGER`.

Поточні механізми мають такі прогалини:

- `AdminGuard` перевіряє лише JWT-роль і не перевіряє активний статус користувача.
- Dashboard, data-source і більшість chart mutation endpoint-ів мають лише JWT guard.
- Видалення chart окремо перевіряє ADMIN/ANALYST.
- Немає role guard для dashboard/data-source mutation.
- `/users/:id/status` дозволяє лише ADMIN і фільтрує користувача за поточною організацією.
- Update role вимагає повторний пароль адміністратора та перевіряє org, що є сильним механізмом.
- У [users.controller.ts](/Volumes/VolumeDate01/metric-render-backend/src/users/users.controller.ts) декларація update status не має `ValidationPipe`, хоча DTO типізований вручну.

Потрібна одна узгоджена політика ролей і unit/e2e перевірки усіх combinations.

## 7. База даних і міграції

Docker Compose використовує SQL init-файл [backup-db/backup.sql](/Volumes/VolumeDate01/metric-render-backend/backup-db/backup.sql). README згадує інший файл, і це збиває операційний сценарій.

Позитивні аспекти:

- `synchronize: false`;
- міграції UUID виконані в одній транзакції;
- є блокування таблиць під час UUID conversion.
- у audit-logs є індекс `(organizationId, createdAt)`.

Ризики:

- немає TypeORM migration runner або класифікованої версії міграцій;
- SQL міграції не мають автоматичного порядку застосування;
- README дає ручний спосіб застосування і попереджає застосовувати як backup;
- backup-директория містить кілька snapshot-файлів і dump-файлів у кодовому репозиторії;
- міграція 20261110 має неузгоджені старі поля `user_id` і поточну схему з `organization_id`;
- немає foreign keys/relationships у entity для dashboard/chart/data source;
- немає єдиного migration metadata mechanism.

Рекомендація: перейти на TypeORM migrations або застосовувати єдиний SQL migration runner з таблицею version, перевіркою checksums і CI migration rehearsal.

## 8. Docker і розгортання

Docker Compose містить PostgreSQL, pgAdmin, Mailpit і Redis, але не містить сам NestJS API.

У репозиторії не знайдено:

- `Dockerfile`;
- `Dockerfile.multistage`;
- `docker-build-run.sh`;
- `Dockerfile.*`;

Ці назви згадані в README, тому частина інструкцій розгортання не відповідає стану репозиторію.

Додаткові проблеми:

- compose не має healthcheck для Redis або Mailpit;
- API має Redis URL localhost через fallback, але в Compose Redis доступний на service name `redis`;
- MailerModule жорстко використовує localhost:1025, що не є `mailpit` всередині Docker Compose;
- Docker Compose не задає ресурсні ліміти;
- немає секції production API і reverse proxy.
- `.env.example` не містить Redis, Mailer і APP URL змінних.

## 9. Конфігурація і секрети

Позитивно:

- `.env` і локальні env-файли є в `.gitignore`;
- `.env.example` не містить реальних production-секретів.

Проблеми:

- production є багато захардкоджених значень і fallback;
- JWT token lifetime — 7 днів, що розширює вікно вкраденого токена;
- не налаштовані audit retention policies;
- Redis не налаштований з password/TLS;
- PostgreSQL доступний на host port і не має Docker TLS;
- у pgAdmin є stored server config з localhost-схемою і admin credentials, але це типова dev-конфігурація.

## 10. Якість коду

Сильні сторони:

- модульна структура відповідає NestJS;
- domain exceptions і HTTP exceptions використовуються локально;
- окремі unit tests і integration test присутні;
- є State і Observer патерни в auth;
- є UUID валидація для chart і data source створення.

Слабкі сторони:

- багато коментарів у стилі “змінили” замість пояснення бізнес-правил;
- багато `any` і `as any`;
- методи dashboard/service мають неузгоджені назви параметрів `userId` замість `organizationId`;
- використовується console.log для runtime запитів;
- немає `Logger`/correlation ID;
- немає DTO для більшості controllers;
- частина Entity-методів не має типів для JSON;
- немає pagination для users/audit/charts/data-sources/dashboards;
- `findAll()` може повернути необмежену кількість записів;
- audit logs обмежені 100 записами в одній відповіді без пагінації.

## 11. Покриття тестами

Існує 6 suite-файлів:

- auth DTO tests;
- auth integration tests;
- auth observer/state tests;
- chart service tests;
- data source service tests;
- app e2e skeleton.

Поточні launch-проблеми перекривають значну частину suite. Є функціональні прогалини в тестах:

- немає тестів tenant isolation;
- немає тестів cross-organization dashboard/source/chart;
- немає тестів PENDING/REJECTED JWT;
- немає тестів ролей users/dashboards/data-sources;
- немає тестів replay OTP/reset token;
- немає тестів CSV traversal і remote sheet size;
- немає HTTP-level test для CORS, validation pipe, 401/403;
- integration test uses invalid/legacy organizationId in one fixture and better-sqlite3, що потребує узгодження з entity UUID.

## 12. План виправлення

### P0 — до production

1. Заборонити старі JWT для PENDING/REJECTED користувачів.
2. Вимкнути CAPTCHA-fail-open; вимагати secret при registration.
3. Прибрати JWT/DB fallback secret у production.
4. Захистити або видалити публічний `/users?email=...`.
5. Закрити cross-tenant зв’язки chart/dashboard/data source.
6. Додати global validation і role matrix.
7. Виправити Docker/compose API deployment і SMTP/Redis hostnames.

### P1 — до масштабування

1. Налаштувати Jest/ESM і повернути всі suite до зеленого стану.
2. Виправити lint error і всі warnings.
3. Ввести CSV canonical path/symlink/size/row limits.
4. Додати timeout/limit для Google Sheets fetch.
5. Додати pagination та максимальні limits для SQL find endpoints.
6. Додати Helmet, CORS allowlist, global throttling.
7. Впровадити proper TypeORM migration runner.
8. Додати health checks і structured logs.

### P2 — зміцнення

1. Додати Docker production image та CI pipeline.
2. Додати data source min/max entity fields або видалити зайву міграцію.
3. Відокремити REST source access у backend або чітко задокументувати frontend-only workflow.
4. Додати audit retention і export.
5. Додати контрактні DTO і OpenAPI.
6. Додати database constraints/indexes для org ownership.
7. Додати backup restore drills і migration rollback plan.

## 13. Рекомендований мінімальний security patch

До випуску достатньо зробити ці зміни спочатку:

- [JwtStrategy.validate()](/Volumes/VolumeDate01/metric-render-backend/src/auth/jwt.strategy.ts): перевіряти ACTIVE.
- [AuthModule/JwtModule](/Volumes/VolumeDate01/metric-render-backend/src/auth/auth.module.ts): вимагати JWT_SECRET через bootstrap.
- [AuthService.verifyCaptcha()](/Volumes/VolumeDate01/metric-render-backend/src/auth/auth.service.ts): fail closed.
- [UsersController.findByQuery()](/Volumes/VolumeDate01/metric-render-backend/src/users/users.controller.ts): захистити AdminGuard або видалити.
- [ChartsService.create/update()](/Volumes/VolumeDate01/metric-render-backend/src/charts/charts.service.ts): перевіряти organizationId dashboard і sources.
- [main.ts](/Volumes/VolumeDate01/metric-render-backend/src/main.ts): явний CORS allowlist і global ValidationPipe.
- [DataSourcesService.readCsvData()](/Volumes/VolumeDate01/metric-render-backend/src/data-sources/data-sources.service.ts): canonical/containment check.
- [docker-compose.yml](/Volumes/VolumeDate01/metric-render-backend/docker-compose.yml): додати API або актуалізувати README.
- Jest: налаштувати ESM та перевести unit suite до автоматичного успішного запуску.
