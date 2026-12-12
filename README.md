# Recall API

**Recall** es el REST API de una plataforma web que recibe audio de reuniones, clases y entrevistas, lo transcribe (Amazon Transcribe) y genera resúmenes con IA (Amazon Bedrock), sin depender de un dispositivo dedicado.

## Producción

El API se despliega en AWS y se publica con HTTPS en un dominio de CloudFront (sin dominio propio). El cliente son las vistas web que sirve el mismo API. Toda la infraestructura está en [Terraform](infra/) y la crea y actualiza GitHub Actions al integrar en `main`; cuando no se usa se destruye con el workflow **Terraform destroy** para no gastar (ver [Despliegue en AWS](#despliegue-en-aws)).

**La URL cambia cada vez que se recrea la infraestructura.** La actual sale en el resumen del último despliegue (*Actions* → *CI* → job *Infraestructura (Terraform)*) y con `terraform -chdir=infra/production output app_url`. Si producción está apagada, no responde.

| Qué | Ruta sobre la URL de CloudFront (`https://<id>.cloudfront.net`) |
| --- | --- |
| **Cliente** (vistas web) | `/login` |
| **API** (URL base) | `/api/v1` |
| Documentación interactiva (Swagger) | `/docs` |
| Health check | `/health/ready`: 200 si la base de datos responde |
| Versión desplegada | `/health/live`: `version` es el SHA corto del commit |
| Tiempo real (Socket.IO) | `wss://<id>.cloudfront.net` |

**Usuarios de prueba en producción.** Son los del [seed](#datos-de-prueba-seed), con otra contraseña: la de `SEED_PASSWORD` de producción, que genera Terraform y se lee de SSM (`aws ssm get-parameter --name /recall/prod/SEED_PASSWORD --with-decryption`). Se entrega aparte junto con la URL: este repositorio es público y `Recall2026!` daría acceso de administrador a cualquiera. Después de recrear la infraestructura la base está vacía y la contraseña es otra: hay que volver a correr el seed (ver [Despliegue continuo, migraciones y seed](#despliegue-continuo-migraciones-y-seed)).

| Usuario | Rol | Para probar |
| --- | --- | --- |
| `sebastian@recall.app` | `ADMIN` | Ver y editar todo, listar y borrar usuarios, cambiar roles |
| `ana.lopez@recall.app` | `USER` | Sus grabaciones, transcripciones y resúmenes; 403 con las de otros |
| `laura.sanchez@recall.app` | `USER`, correo **sin verificar** | 403 `EMAIL_NOT_VERIFIED` al crear, procesar o subir |

Los demás usuarios del seed (`emilio@`, `carlos.ramirez@`, `mariana.torres@` y `diego.hernandez@`, todos `@recall.app`) son `USER`. En producción el API **no manda correos a `@recall.app`** (`MAIL_BLOCKED_DOMAINS`): ese dominio no es nuestro. Para probar la verificación de correo, la recuperación de contraseña o el aviso de resumen listo, registra una cuenta con un correo real; el login con Google también funciona.

**Integrantes:** Daniel Sebastián Macías Macías ([@sebastian0023](https://github.com/sebastian0023)) y Emilio Daniel Guzmán Seda ([@Danieltlacuache](https://github.com/Danieltlacuache)). Ver [Integrantes](#integrantes).

### Arquitectura

```mermaid
flowchart LR
    C["Navegador, Postman<br/>o socket.io-client"] -->|"HTTPS y WSS"| CF["CloudFront<br/>*.cloudfront.net"]
    CF -->|"HTTP :80<br/>solo desde CloudFront"| ALB["Application<br/>Load Balancer"]
    ALB -->|":3000<br/>health check /health/ready"| API["ECS Fargate ARM64<br/>servicio recall-api"]
    API -->|"TLS, usuario recall_app"| RDS[("RDS PostgreSQL 17<br/>privada")]
    API --> S3[("S3<br/>recall-audio-prod")]
    API --> TR["Amazon Transcribe"]
    API --> BR["Amazon Bedrock<br/>Claude Haiku 4.5"]
    API -->|"SMTP 465"| MAIL["Gmail"]
    API -->|"OAuth 2.0"| GOOGLE["Google"]
    C -.->|"PUT y GET con URL firmada"| S3
    SSM["SSM Parameter Store<br/>secretos"] -.->|"al arrancar la tarea"| API
    API -.->|"logs JSON"| CW["CloudWatch Logs"]
    GH["GitHub Actions<br/>OIDC"] -->|"imágenes"| ECR["ECR<br/>recall-api"]
    GH -->|"migraciones y despliegue"| API
    ECR -.-> API
```

- **Cada capa solo acepta a la anterior:** el ALB solo recibe tráfico de CloudFront (security group con la *prefix list* de CloudFront), las tareas solo del ALB y RDS solo de las tareas. RDS no tiene IP pública.
- **Sin llaves de AWS:** el API usa los permisos de su *task role* (S3, Transcribe y Bedrock) y los secretos le llegan de SSM Parameter Store al arrancar. GitHub despliega con credenciales temporales por OIDC.
- **Despliegue continuo:** cada integración en `main` que pasa los checks construye las imágenes, aplica las migraciones y actualiza el servicio. Ver [Despliegue en AWS](#despliegue-en-aws) y [Configuración para el cliente](#configuración-para-el-cliente).

## Qué incluye

- **Persistencia:** PostgreSQL 17 + Prisma 7, con CRUD de users, recordings, transcriptions y summaries, y migraciones versionadas.
- **Validación y errores:** zod valida body, params y query antes del controlador; un middleware central responde los errores en JSON con el status correcto.
- **Autenticación propia:** registro y login con contraseña (bcrypt) y sesión con JWT (HS256). Login con Google opcional (OAuth 2.0 / OpenID Connect).
- **Roles y permisos:** `USER` y `ADMIN`, con revisión del rol y del dueño de cada recurso (401 sin sesión, 403 sin permiso).
- **Vistas con Handlebars:** registro, login, inicio, grabaciones, detalle y usuarios, con datos reales y la misma sesión.
- **Datos de prueba** repetibles con `npm run seed` y **colección de Postman** con casos de error y de seguridad.
- **Documentación interactiva** con Swagger (OpenAPI 3) en [`/docs`](http://localhost:3000/docs). Ver [Documentación del API](#documentación-del-api-swagger).
- **Logs** con pino: una línea por petición con su id (`X-Request-Id`), errores con stack y sin contraseñas ni tokens. Ver [Logs](#logs).
- **Servicio de terceros:** transcripción con Amazon Transcribe y resúmenes con Claude Haiku 4.5 en Amazon Bedrock, desde un solo módulo con tiempo límite y errores 502/503/504. Ver [Servicio de terceros](#servicio-de-terceros-amazon-transcribe-y-claude-en-amazon-bedrock).
- **Archivos:** audio de la grabación (privado) y foto de perfil (pública), subidos con multer y validados por contenido, guardados en S3 o en disco local con URLs firmadas que vencen. Ver [Almacenamiento](#almacenamiento-de-archivos), [Subida](#subida-de-archivos-multipart) y [Descarga](#consulta-descarga-y-eliminación-de-archivos).
- **Tiempo real** con Socket.IO en el mismo puerto, autenticado con el mismo token: el estado de la transcripción, los resúmenes nuevos y los cambios de audio llegan sin recargar. Ver [Tiempo real](#tiempo-real-socketio) y [Probar el tiempo real](#probar-el-tiempo-real).
- **CI/CD** con GitHub Actions: ESLint, build, pruebas con cobertura, migraciones + seed + colección, SonarQube con Quality Gate y **despliegue continuo a AWS** al integrar en `main`.
- **Producción en AWS:** ECS Fargate detrás de un ALB y CloudFront (HTTPS), RDS PostgreSQL privada, S3, secretos en SSM y logs en CloudWatch. Ver [Producción](#producción) y [Despliegue en AWS](#despliegue-en-aws).

El documento del proyecto (versión 6, la final) está en la raíz: [documentacion.pdf](documentacion.pdf). Su fuente editable es [docs/documentacion.md](docs/documentacion.md): para regenerar el PDF, abre el archivo en VS Code con la extensión **Markdown PDF** (`yzane.markdown-pdf`, recomendada en `.vscode/extensions.json`), haz clic derecho → *Markdown PDF: Export (pdf)* y reemplaza `documentacion.pdf` en la raíz con el resultado. El encabezado y el pie de página ya están configurados en `.vscode/settings.json`.

## Stack

| Capa | Tecnología |
| --- | --- |
| Lenguaje | TypeScript (`strict`) |
| Validación | zod |
| Runtime | Node.js 24 LTS |
| Framework | Express 5 |
| Base de datos | PostgreSQL 17 (Docker Compose en local, Amazon RDS en producción) |
| ORM | Prisma 7 |
| Autenticación | bcryptjs (contraseñas) + jsonwebtoken (JWT HS256) |
| Logging | pino + pino-http (pino-pretty en desarrollo) |
| Servicio de terceros | AWS SDK v3 (Amazon Transcribe) + `@anthropic-ai/bedrock-sdk` (Claude Haiku 4.5 en Amazon Bedrock) |
| Archivos | multer (en memoria) + file-type; Amazon S3 o disco local (`STORAGE_DRIVER`) |
| Tiempo real | Socket.IO (servidor) + socket.io-client (demo de consola) |
| Documentación del API | OpenAPI 3 con swagger-jsdoc + swagger-ui-express |
| Vistas | Handlebars (express-handlebars) |
| Linter | ESLint + typescript-eslint |
| Gestor de paquetes | npm |
| Infraestructura | AWS: ECS Fargate (ARM64), Application Load Balancer, CloudFront, RDS, S3, ECR, SSM Parameter Store y CloudWatch Logs |
| CI/CD | GitHub Actions (OIDC hacia AWS) y SonarQube Cloud |

## Requisitos

- Node.js 24 o más nuevo (`.nvmrc` fija la 24, la misma del `Dockerfile` y del CI: `nvm use`; `engines` en `package.json` pide `>=24`)
- Docker (con Docker Compose)

## Cómo correrlo

```bash
npm ci
cp .env.example .env
docker compose up -d
npx prisma migrate deploy
npm run seed
npm run build && npm start
```

1. `npm ci` instala las dependencias y genera el cliente de Prisma (`postinstall`).
2. `cp .env.example .env` crea tu configuración. Los valores por defecto funcionan tal cual con el `docker-compose.yml` (incluye un `JWT_SECRET` de desarrollo; para un servidor real genera uno propio, ver [Variables de entorno](#variables-de-entorno)). **Los archivos se guardan en Amazon S3** (`STORAGE_DRIVER=s3`, el valor de `.env.example`): llena `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` y `S3_BUCKET` siguiendo el paso a paso de [Almacenamiento](#almacenamiento-de-archivos) (bucket privado y usuario de IAM con permisos mínimos) y [Servicio de terceros](#servicio-de-terceros-amazon-transcribe-y-claude-en-amazon-bedrock) (Claude Haiku 4.5 en Bedrock). Con S3 nada se escribe en el disco del servidor. Sin las llaves, el seed avisa que omitió los archivos de ejemplo y los endpoints de archivos, transcripción y resúmenes responden 503; el resto del API funciona igual. **Solo para desarrollar sin cuenta de AWS** se puede usar `STORAGE_DRIVER=local` (carpeta `uploads/`, como en el CI): así subir, descargar y borrar archivos y el tiempo real funcionan, pero no la transcripción.
3. `docker compose up -d` levanta PostgreSQL en el puerto `5432` (usuario, contraseña y base: `recall`) y Mailpit, el servidor de correo de pruebas (ver [Correo](#correo)). Espera unos segundos a que acepte conexiones antes del siguiente paso.
4. `npx prisma migrate deploy` aplica las migraciones versionadas en `prisma/migrations`.
5. `npm run seed` limpia la BD y carga los datos de prueba, con dos avatares y un audio de ejemplo (ver [Datos de prueba](#datos-de-prueba-seed)).
6. `npm run build && npm start` compila y arranca el API en el puerto `PORT` (por defecto `3000`). Al arrancar escribe en el log `Connected to the database. Recall API listening`.
7. Abre <http://localhost:3000>: te lleva a `/login`. Entra con un usuario del seed (ver [Roles y permisos](#roles-y-permisos)) o crea una cuenta en `/register`. Para probar el API, abre la documentación interactiva en <http://localhost:3000/docs> o importa la colección de Postman. Para ver los eventos en vivo, en otra terminal corre `npm run socket:demo` (ver [Probar el tiempo real](#probar-el-tiempo-real)).

Para desarrollo: `npm run dev` (recarga automática). Cada petición escribe una línea en la terminal (ver [Logs](#logs)).

Si prefieres una base en la nube (Supabase, Neon, etc.), cambia `DATABASE_URL` en tu `.env` y omite `docker compose up -d`.

Verificación:

```bash
curl localhost:3000/health
curl localhost:3000/health/ready   # 200 si la base de datos responde; 503 si no
curl -s localhost:3000/api/v1/auth/login -H "Content-Type: application/json" \
  -d '{"email":"ana.lopez@recall.app","password":"Recall2026!"}'   # devuelve data.accessToken
curl localhost:3000/api/v1/recordings -H "Authorization: Bearer <accessToken>"
```

### Variables de entorno

Todas están en `.env.example`. **Nunca se suben credenciales al repositorio** (`.env` está en `.gitignore`).

| Variable | Descripción |
| --- | --- |
| `PORT` | Puerto del API (3000) |
| `NODE_ENV` | `development` (por defecto) o `production`. En producción los logs salen en JSON, las cookies llevan `Secure` y el API **no arranca** si falta `DATABASE_URL`, `JWT_SECRET`, `APP_URL` (con `https://`), `CORS_ORIGINS`, `S3_BUCKET` o `SMTP_HOST`: escribe una línea JSON con el nombre de la variable (nunca su valor) y termina con código 1 |
| `TRUST_PROXY` | Cuántos proxies hay delante del API, para que `req.ip` sea la IP del cliente. Vacío en desarrollo (ninguno); `2` en producción (CloudFront → ALB). Solo acepta un número, no `true` |
| `APP_VERSION` | Versión que devuelve `GET /health/live`. Vacía = `dev`; en producción el pipeline pone el SHA del commit |
| `LOG_LEVEL` | Nivel mínimo del log: `fatal`, `error`, `warn`, `info` (por defecto), `debug`, `trace` o `silent`. Ver [Logs](#logs) |
| `DATABASE_URL` | Cadena de conexión a PostgreSQL (obligatoria) |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Credenciales con las que Docker crea la BD |
| `JWT_SECRET` | Secreto con el que se firman los JWT (obligatorio, mínimo 32 caracteres). El valor de `.env.example` es solo de desarrollo y se rechaza con `NODE_ENV=production`. Para generar uno: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `JWT_EXPIRES_IN` | Duración de la sesión: segundos (`3600`) o un número con unidad (`30s`, `15m`, `1h`, `7d`). Por defecto `1h`. Para probar un token expirado, bájala (p. ej. `5s`) y reinicia el API |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Servidor SMTP. Por defecto `localhost:1025` (Mailpit, sin autenticación). Ver [Correo](#correo) |
| `MAIL_FROM` | Remitente de los correos. Por defecto `Recall <no-reply@recall.local>` |
| `MAIL_BLOCKED_DOMAINS` | Dominios a los que el API nunca manda correo (y sus subdominios), separados por comas. Vacía en desarrollo; en producción `recall.app`, el dominio de los usuarios del seed, que no es nuestro. El correo bloqueado se anota en el log (`Email not sent`, `reason: blocked_domain`) y la petición responde igual |
| `SEED_PASSWORD` | Contraseña de los usuarios del seed. Vacía = `Recall2026!`. Con `NODE_ENV=production` es obligatoria, de 12 caracteres o más y distinta de `Recall2026!`; si no, el seed termina con código 1 **antes de borrar nada** |
| `APP_URL` | Dirección pública del API; con ella se arman los enlaces de los correos. Por defecto `http://localhost:<PORT>` |
| `VERIFY_TOKEN_TTL` | Vigencia del enlace de verificación de correo, con el mismo formato que `JWT_EXPIRES_IN`. Por defecto `24h` |
| `RESET_TOKEN_TTL` | Vigencia del enlace para recuperar la contraseña. Por defecto `1h` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Login con Google (opcional). Sin ellas el botón no aparece. Ver [Login con Google](#login-con-google) |
| `AWS_REGION` | Región de S3, Transcribe y Bedrock. Por defecto `us-east-1` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credenciales de AWS. Si se dejan vacías, el SDK usa `~/.aws/credentials` (`aws configure`) o el rol de la instancia |
| `S3_BUCKET` | Bucket privado donde se guarda el audio y el JSON de Transcribe. **Sin él la integración con AWS queda apagada** (subir, procesar y resumir responden 503). Ver [Audio, transcripción y resúmenes con IA](#audio-transcripción-y-resúmenes-con-ia-aws) |
| `STORAGE_DRIVER` | Dónde se guardan los archivos: `s3` (el valor de `.env.example` y el de por defecto; producción y evaluación) o `local` (solo para desarrollar sin AWS y para el CI). Ver [Almacenamiento de archivos](#almacenamiento-de-archivos) |
| `LOCAL_STORAGE_DIR` | Carpeta del driver `local`. Por defecto `uploads` |
| `FILE_URL_TTL` | Vigencia de las URLs firmadas para descargar archivos, mismo formato que `JWT_EXPIRES_IN`. Por defecto `5m` |
| `MAX_AUDIO_BYTES`, `MAX_AVATAR_BYTES` | Tamaño máximo en bytes del audio (por defecto `26214400`, 25 MB) y del avatar (por defecto `2097152`, 2 MB). Ver [Subida de archivos](#subida-de-archivos-multipart) |
| `CORS_ORIGINS` | Orígenes que pueden llamar al API desde un navegador, separados por coma. Por defecto `APP_URL` |
| `UPLOAD_URL_TTL` | Vigencia de la URL firmada para subir el audio, mismo formato que `JWT_EXPIRES_IN`. Por defecto `15m` |
| `TRANSCRIBE_LANGUAGE` | Idioma del audio para Amazon Transcribe. Por defecto `es-US` |
| `BEDROCK_MODEL_ID` | Modelo de Bedrock para los resúmenes. Por defecto `us.anthropic.claude-haiku-4-5-20251001-v1:0` (Claude Haiku 4.5) |
| `TRANSCRIBE_TIMEOUT_MS`, `S3_TIMEOUT_MS`, `BEDROCK_TIMEOUT_MS` | Tiempo límite de cada llamada, en milisegundos. Por defecto `10000`, `10000` y `60000`. Si se pasa, el API responde 504 `EXTERNAL_SERVICE_TIMEOUT`. Ver [Servicio de terceros](#servicio-de-terceros-amazon-transcribe-y-claude-en-amazon-bedrock) |
| `AWS_MAX_ATTEMPTS`, `BEDROCK_MAX_RETRIES` | Reintentos con espera ante errores temporales: intentos totales en Transcribe y S3 (por defecto `2`) y reintentos en Bedrock (por defecto `1`) |
| `BEDROCK_BASE_URL` | Opcional. Cambia la URL de Bedrock; sirve para simular un servicio que no responde (por ejemplo `http://localhost:9`). Vacía usa la de AWS |

#### Desarrollo y producción

En desarrollo todo sale del `.env`. En producción no hay `.env`: los valores no secretos van en el `environment` de la task definition ([infra/production/ecs.tf](infra/production/ecs.tf)) y los secretos en **SSM Parameter Store** (`/recall/prod/*`, [infra/production/secrets.tf](infra/production/secrets.tf)), que ECS inyecta al arrancar la tarea.

| Variable | Desarrollo (`.env`) | Producción | Dónde vive en producción |
| --- | --- | --- | --- |
| `NODE_ENV` | `development` | `production` | Task definition |
| `PORT`, `LOG_LEVEL` | `3000`, `info` | `3000`, `info` | Task definition |
| `APP_URL`, `CORS_ORIGINS` | `http://localhost:3000` | La URL de CloudFront (Terraform la toma de la distribución) | Task definition |
| `TRUST_PROXY` | Vacía | `2` (CloudFront → ALB) | Task definition |
| `APP_VERSION` | Vacía (`dev`) | SHA corto del commit | La pone el pipeline en la task definition |
| `DATABASE_URL` | PostgreSQL de Docker Compose | RDS con el usuario `recall_app` y `sslmode=verify-full` | SSM (SecureString) |
| `JWT_SECRET` | El de ejemplo | Aleatorio, de 64 caracteres, generado por Terraform | SSM (SecureString) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `MAIL_FROM` | Mailpit (`localhost:1025`) | Gmail (`smtp.gmail.com:465` con TLS) | SSM (String), desde los secrets del environment `production` |
| `SMTP_USER`, `SMTP_PASS` | Vacías | La cuenta de Gmail y su contraseña de aplicación | SSM (SecureString), desde los secrets del environment `production` |
| `MAIL_BLOCKED_DOMAINS` | Vacía | `recall.app` | Task definition |
| `GOOGLE_CLIENT_ID` | Opcional | Cliente OAuth de Google Cloud | SSM (String), desde los secrets del environment `production` |
| `GOOGLE_CLIENT_SECRET` | Opcional | Secreto del mismo cliente | SSM (SecureString), desde los secrets del environment `production` |
| `GOOGLE_CALLBACK_URL` | `http://localhost:3000/google_confirm` | `<URL de CloudFront>/google_confirm` (output `google_callback_url`) | Task definition |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Llaves de un usuario de IAM | **No existen**: el API usa el *task role* `recall-api-task` | — |
| `AWS_REGION`, `STORAGE_DRIVER` | `us-east-1`, `s3` | `us-east-1`, `s3` | Task definition |
| `S3_BUCKET` | `recall-audio-dev` | `recall-audio-prod` | Task definition |
| `SEED_PASSWORD` | Vacía (`Recall2026!`) | Aleatoria, generada por Terraform; se entrega aparte | SSM (SecureString), solo en la task de tools |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `recall` | No se usan (son de Docker Compose) | — |
| Las demás (`JWT_EXPIRES_IN`, vigencias, tiempos límite y tamaños máximos) | Valor por defecto | Valor por defecto | El código |

> Todas las rutas del API, excepto `/health`, `/health/live`, `/health/ready`, `register` y `login`, exigen `Authorization: Bearer <token>`. Ver [Roles y permisos](#roles-y-permisos).

## Scripts

| Script | Comando |
| --- | --- |
| `npm run dev` | `tsx watch src/index.ts` |
| `npm run build` | `prisma generate && tsc` |
| `npm start` | `node dist/index.js` |
| `npm run db:deploy` | `prisma migrate deploy` (aplica migraciones existentes) |
| `npm run db:bootstrap` | `tsx prisma/bootstrap-db.ts`: en RDS, con el usuario maestro, crea o actualiza el usuario `recall_app` y su base (lee `DB_HOST`, `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD` y `APP_DB_PASSWORD`; lo corre la task de tools) |
| `npm run db:release` | `db:bootstrap` y después `prisma migrate deploy`: el comando por defecto de la task de tools en cada despliegue |
| `npm run db:migrate` | `prisma migrate dev` (crea una migración nueva en desarrollo) |
| `npm run db:generate` | `prisma generate` |
| `npm run seed` | `tsx prisma/seed.ts` (limpia y carga los datos de prueba, con sus archivos) |
| `npm run socket:demo` | `tsx scripts/socket-demo.ts`: cliente de Socket.IO de consola para ver los eventos en vivo (ver [Probar el tiempo real](#probar-el-tiempo-real)) |
| `npm run lint` | ESLint sobre todo el proyecto (`npm run lint:fix` corrige lo automático) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run`: corre todas las pruebas (ver [Pruebas](#pruebas)) |
| `npm run test:watch` | `vitest` en modo observador |
| `npm run test:coverage` | `vitest run --coverage`: pruebas y reporte de cobertura en `coverage/` |

## Pruebas

Las pruebas usan **Vitest** y **Supertest** y viven en [tests/](tests), fuera de `src/`, así `tsc` no las compila a `dist/`. Supertest llama directo a `app` ([src/app.ts](src/app.ts) no abre el puerto), sin levantar el servidor.

```bash
docker compose up -d db
npm test
npm run test:coverage
```

- **Base de datos propia:** las pruebas usan `recall_test` en el mismo PostgreSQL de `docker compose` (`postgresql://recall:recall@localhost:5432/recall_test`), nunca la de desarrollo. Antes de correr, [tests/setup/global.ts](tests/setup/global.ts) crea la base si no existe y aplica las migraciones (`prisma migrate deploy`). Para otra base usa `TEST_DATABASE_URL`; su nombre debe terminar en `_test`, porque las pruebas vacían sus tablas entre casos.
- **Entorno fijo:** [tests/setup/test-env.ts](tests/setup/test-env.ts) pone `NODE_ENV=test`, un `JWT_SECRET` solo de prueba, `STORAGE_DRIVER=local` en una carpeta temporal, `S3_BUCKET` vacío y `LOG_LEVEL=silent`. No usa tu `.env` para nada de esto.
- **Sin servicios externos:** [tests/setup/mocks.ts](tests/setup/mocks.ts) reemplaza con `vi.mock` el envío de correos y los clientes de Amazon Transcribe y de Bedrock: las pruebas no mandan correos ni llaman a AWS.
- **Una suite a la vez:** los archivos de prueba corren uno tras otro (`fileParallelism: false`) porque comparten la base de datos. [tests/helpers/db.ts](tests/helpers/db.ts) trae `resetDatabase()` para vaciar las tablas y `createUser()` para crear un usuario con su token.
- **Cobertura:** `npm run test:coverage` mide `src/` (sin el cliente generado de Prisma ni los puntos de arranque `src/index.ts` y `src/server.ts`) y deja el reporte HTML en `coverage/index.html`.

**Qué cubren** (170 pruebas en 19 archivos, todas en verde; en el CI de `main`: 66.7 % de líneas, 64.4 % de sentencias, 61.7 % de funciones y 49.2 % de ramas):

| Archivo | Tipo | Qué prueba |
| --- | --- | --- |
| `unit/env.test.ts` | Unitaria | Configuración en producción: nombra las variables que faltan, exige `https://` en `APP_URL`, nunca muestra el valor de un secreto; `TRUST_PROXY`, `APP_VERSION` y `MAIL_BLOCKED_DOMAINS` |
| `unit/seed-password.test.ts` | Unitaria | `SEED_PASSWORD`: `Recall2026!` por defecto en desarrollo; en producción obligatoria, de 12 caracteres o más y distinta de la de desarrollo, sin mostrar el valor en el error |
| `unit/mail-blocked-domains.test.ts` | Unitaria | Con `MAIL_BLOCKED_DOMAINS` no se llama al SMTP para ese dominio ni sus subdominios (sí para los demás) y el log no lleva el correo ni el enlace |
| `unit/token.test.ts` | Unitaria | JWT HS256 con solo `sub`, `iat` y `exp`; rechaza firma alterada, `sub` cambiado, otra clave, `alg: none` y token expirado |
| `unit/password.test.ts` | Unitaria | bcrypt de 10 rondas con sal aleatoria; compara bien y mal |
| `unit/one-time-token.test.ts` | Unitaria (con BD) | Solo se guarda el sha256; un solo uso, también con dos usos a la vez; vence; uno nuevo invalida el anterior |
| `unit/permissions.test.ts` | Unitaria | Cada rol contra cada regla: `assertCanAccess`, `requireRole`, `requireSelfOrAdmin` y `requireVerifiedEmail` |
| `unit/schemas.test.ts` | Unitaria | Esquemas zod: correo, contraseña, campos de más, UUID, enums y segmentos |
| `unit/upload-validation.test.ts` | Unitaria | Validación de archivos por contenido: mp3 real pasa; `.txt` y `.exe` renombrados dan 422; 413 y 400 |
| `unit/error-handler.test.ts` | Unitaria | Prisma (P2002 → 409, P2025 → 404…), multer (413, 400) y 500 sin *stack* en la respuesta |
| `unit/external.test.ts` | Unitaria | Servicio de terceros: timeout → 504, error del proveedor → 502, sin configurar → 503 |
| `unit/openapi-version.test.ts` | Unitaria | `info.version` de OpenAPI igual a la de `package.json` y todas las rutas documentadas |
| `integration/auth.test.ts` | Integración | Registro, 409, login con el mismo 401, token expirado, verificación de correo y recuperación de contraseña |
| `integration/recordings.test.ts` | Integración | 403 por rol y por dueño, CRUD completo, 400 con `details`, 404, borrado en cascada y 503 sin AWS |
| `integration/transcriptions-summaries.test.ts` | Integración | CRUD de transcripciones y resúmenes, 409 por duplicada y correo «Tu resumen está listo» |
| `integration/files.test.ts` | Integración | Avatar y audio con el driver local: público, privado, URL firmada, firma alterada, 413, 422 y 409 |
| `integration/health-cors.test.ts` | Integración | `/health`, `/health/live` (con la versión) y `/health/ready` (200, 503 si Prisma falla y 503 si la base no contesta en 2 s), CORS permitido y no permitido, 404 en JSON |
| `integration/realtime.test.ts` | Integración | Socket.IO en un puerto aleatorio: `UNAUTHORIZED`, `recording:join` con sus códigos y eventos que llegan al dueño y al admin, y no a otro usuario |
| `smoke.test.ts` | Humo | La base de pruebas: `/health`, base `_test`, registro sin correo real y login |

En el CI corren en el job **Pruebas y cobertura** (ver [CI/CD](#cicd-github-actions)), que deja la tabla de cobertura en el resumen del workflow y sube el reporte como artifact.

## Datos de prueba (seed)

`npm run seed` ([prisma/seed.ts](prisma/seed.ts)) borra el contenido de las tablas y vuelve a cargar los mismos registros dentro de una transacción. Se puede correr las veces que sea sin errores ni duplicados.

**En producción** los usuarios son los mismos, pero la contraseña sale de `SEED_PASSWORD` (guardada en SSM, [prisma/seed-password.ts](prisma/seed-password.ts)) y no es `Recall2026!`: el repositorio es público y con ella cualquiera entraría como admin. Se entrega aparte, junto con la URL. Además el API no manda correos a `@recall.app` (`MAIL_BLOCKED_DOMAINS`): para probar el correo en producción, registra una cuenta con un correo real.

| Entidad | Registros | Notas |
| --- | --- | --- |
| `User` | 7 | Diego sin grabaciones, para probar el borrado, y Laura con el correo **sin verificar** (`emailVerified: false`), para probar el 403 `EMAIL_NOT_VERIFIED`. Los otros 5 con `emailVerified: true` |
| `Recording` | 8 | Repartidas entre 5 usuarios y con los 4 estados (`UPLOADED`, `PROCESSING`, `DONE`, `FAILED`) |
| `Transcription` | 5 | Una por cada grabación `DONE`, con segmentos por hablante |
| `Summary` | 6 | De las 3 plantillas; una grabación tiene 2 resúmenes |
| `FileAsset` | 4 | Avatar de Sebastián y de Emilio, y audio en "Clase de Cálculo" (Mariana, `UPLOADED`, lista para procesar) y en "Clase de Bases de Datos" (Sebastián) |

**Archivos de ejemplo.** Están en [seed/assets/](seed/assets): dos avatares PNG (menos de 2 KB) y un audio WAV corto con voz en español (14 s, 459 KB). El seed los sube con [storage.service](src/services/storage.service.ts), así que funciona con `STORAGE_DRIVER=local` y con `s3`, y crea sus `FileAsset` con llaves `avatars/<userId>/<uuid>.png` y `recordings/<userId>/<uuid>.wav`. Antes borra del almacenamiento los archivos que tenían los `FileAsset` anteriores. Con `STORAGE_DRIVER=s3` sin `S3_BUCKET` carga todo lo demás y avisa que omitió los archivos.

Los ids son fijos y fáciles de reconocer (`11111111-…-000000000001` = user 1, `22222222-…` = recordings, `33333333-…` = transcriptions, `44444444-…` = summaries, `55555555-…` = files), así la colección de Postman funciona justo después del seed.

## Roles y permisos

Cada usuario tiene un `role` (enum `USER` | `ADMIN`, por defecto `USER`). El middleware `requireAuth` verifica el JWT, lee al usuario de la BD (así el rol siempre está al día) y lo deja en `req.user`; [src/middlewares/authorize.ts](src/middlewares/authorize.ts) y [src/lib/permissions.ts](src/lib/permissions.ts) revisan lo que puede hacer. El token no guarda el rol. Sin token, con un token inválido, alterado o vencido responde 401; sin permiso, 403. En grabaciones, transcripciones y resúmenes, un id inexistente responde 404 antes de revisar al dueño.

| Acción | Invitado | Usuario | Admin |
| --- | --- | --- | --- |
| Registrarse e iniciar sesión | Sí | Sí | Sí |
| Ver su perfil (`GET /auth/me`) | No | Sí | Sí |
| Listar usuarios | No | No | Sí |
| Ver o editar usuario | No | Propio | Todos |
| Cambiar el rol de un usuario | No | No | Sí |
| Eliminar usuario | No | No | Sí |
| Listar grabaciones | No | Propias | Todas |
| Crear grabación | No | A su nombre, **con el correo verificado** | Para cualquier usuario (con el correo verificado) |
| Procesar grabación | No | Propias, **con el correo verificado** | Todas (con el correo verificado) |
| Ver, editar o eliminar grabación | No | Propias | Todas |
| Reenviar el correo de verificación | No | Sí | Sí |
| Listar, ver, crear, editar o eliminar transcripciones y resúmenes | No | De sus grabaciones | Todos |
| Generar un resumen con IA (`summarize`) | No | De sus grabaciones, **con el correo verificado** | Todos (con el correo verificado) |
| Subir, reemplazar, descargar o borrar el audio de una grabación | No | Propias (subir: **con el correo verificado**) | Todas |
| Ver la foto de perfil de un usuario | **Sí (pública)** | Sí | Sí |
| Subir o borrar la foto de perfil | No | La suya | Todas |
| Conectarse por Socket.IO | No (`UNAUTHORIZED`) | Sí | Sí |
| Recibir eventos de una grabación (`recording:join`) | No | Propias (otra: `FORBIDDEN`) | Todas (además recibe todo en `role:admin`) |
| Vistas web | No | Sus datos | Todos los datos |

En `POST /recordings`, `userId` es opcional: si no se envía, la grabación queda a nombre de quien la crea. Un usuario que envía el `userId` de otro recibe 403.

El rol se cambia con `PATCH /users/:id` y `{ "role": "ADMIN" }`, solo como administrador. El registro siempre crea usuarios `USER` (enviar `role` responde 400); el primer administrador viene del seed o se asigna directamente en la base de datos.

**Cómo probarlo.** `npm run seed` crea todos los usuarios con la contraseña `Recall2026!` (guardada con bcrypt en la BD; en producción, la de `SEED_PASSWORD`, ver [Datos de prueba](#datos-de-prueba-seed)):

| Usuario del seed | Rol | Contraseña |
| --- | --- | --- |
| `sebastian@recall.app` | `ADMIN` | `Recall2026!` |
| `ana.lopez@recall.app` | `USER` | `Recall2026!` |
| `laura.sanchez@recall.app` | `USER`, **correo sin verificar** | `Recall2026!` |

Los demás usuarios del seed (`emilio@`, `carlos.ramirez@`, `mariana.torres@`, `diego.hernandez@`, todos `@recall.app`) son `USER`, tienen el correo verificado y usan la misma contraseña.

**Probar el 403 por correo sin verificar.** Inicia sesión como `laura.sanchez@recall.app` y llama `POST /recordings` (o `POST /recordings/:id/process`): responde 403 con `"code": "EMAIL_NOT_VERIFIED"`. Con ese mismo usuario, `POST /auth/resend-verification` manda el enlace a Mailpit (<http://localhost:8025>) y, al abrirlo, la acción deja de estar bloqueada. `npm run seed` la vuelve a dejar sin verificar.

```bash
TOKEN=$(curl -s localhost:3000/api/v1/auth/login -H "Content-Type: application/json" \
  -d '{"email":"ana.lopez@recall.app","password":"Recall2026!"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.accessToken')
curl localhost:3000/api/v1/recordings -H "Authorization: Bearer $TOKEN"
```

En las vistas, entra en <http://localhost:3000/login> con cualquiera de esos correos. La sesión se guarda en una cookie `httpOnly`.

## Audio, transcripción y resúmenes con IA (AWS)

El audio se guarda en **Amazon S3**, se transcribe con **Amazon Transcribe** (con identificación de hablantes) y los resúmenes los genera **Claude Haiku 4.5 en Amazon Bedrock**, con el SDK oficial de Anthropic (`@anthropic-ai/bedrock-sdk`). Las llamadas a Transcribe y Bedrock viven en sus clientes (ver [Servicio de terceros](#servicio-de-terceros-amazon-transcribe-y-claude-en-amazon-bedrock)); el acceso a S3 está en [src/services/storage.service.ts](src/services/storage.service.ts) (ver [Almacenamiento de archivos](#almacenamiento-de-archivos)).

**Flujo por el API** (todas las acciones exigen correo verificado):

1. `POST /recordings/upload-url` con `{ "filename": "reunion.mp3", "contentType": "audio/mpeg" }` → devuelve `uploadUrl` (URL firmada, vence en `UPLOAD_URL_TTL`) y `s3Key` (`recordings/<userId>/<uuid>.mp3`).
2. `PUT <uploadUrl>` con el archivo como body y el **mismo** `Content-Type`. El audio va directo del cliente a S3; no pasa por el API.
3. `POST /recordings` con `{ "title": "...", "s3Key": "<la de arriba>" }` → grabación en `UPLOADED`.
4. `POST /recordings/:id/process` → lanza el trabajo de Transcribe y responde **202** con la grabación en `PROCESSING`. El API sondea el trabajo cada 15 s en segundo plano (y lo retoma si se reinicia); al terminar guarda la transcripción con sus segmentos por hablante y pasa la grabación a `DONE`, o a `FAILED` con `errorMessage`. `GET /recordings/:id` también consulta el trabajo, así que siempre devuelve el estado al día.
5. `POST /recordings/:id/summarize` con `{ "template": "MEETING" }` (`MEETING`, `CLASS` o `INTERVIEW`) → manda la transcripción a Bedrock con el prompt de la plantilla ([src/lib/prompt.ts](src/lib/prompt.ts)), guarda el resumen (201) y envía el correo "Tu resumen está listo".

```bash
# Con $TOKEN de un usuario verificado
UP=$(curl -s localhost:3000/api/v1/recordings/upload-url -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"filename":"reunion.mp3","contentType":"audio/mpeg"}')
curl -X PUT -H 'Content-Type: audio/mpeg' --data-binary @reunion.mp3 "$(echo "$UP" | jq -r .data.uploadUrl)"
ID=$(curl -s localhost:3000/api/v1/recordings -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"title\":\"Reunión\",\"s3Key\":\"$(echo "$UP" | jq -r .data.s3Key)\"}" | jq -r .data.id)
curl -X POST localhost:3000/api/v1/recordings/$ID/process -H "Authorization: Bearer $TOKEN"
# …espera a que GET /recordings/$ID diga DONE…
curl -X POST localhost:3000/api/v1/recordings/$ID/summarize -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"template":"MEETING"}'
```

**Desde las vistas** es lo mismo con botones: en `/recordings` el formulario "Subir grabación" sube el audio a S3 y arranca la transcripción; el detalle se recarga solo mientras está en `PROCESSING` y, al terminar, ofrece "Generar resumen con IA" con la plantilla elegida.

**Reglas.** Solo se transcribe audio subido con `upload-url` para el dueño de la grabación (la `s3Key` debe estar bajo `recordings/<userId del dueño>/`). Formatos: mp3, mp4, m4a, wav, flac, ogg, webm y amr. Una grabación en `PROCESSING` o que ya tiene transcripción responde 409 a `process`; sin transcripción, `summarize` responde 409. Si Transcribe, Bedrock o S3 fallan responde 502, 503 o 504 con su `code` (ver [Servicio de terceros](#servicio-de-terceros-amazon-transcribe-y-claude-en-amazon-bedrock)). Al borrar una grabación también se borran de S3 su audio y el JSON de Transcribe.

### Almacenamiento de archivos

Todo el acceso a archivos pasa por un solo módulo, [src/services/storage.service.ts](src/services/storage.service.ts). Es el único lugar del código que crea un `S3Client`; el resto del API llama a `save`, `getUrl`, `getStream`, `remove`, `exists`, `readText` y `list` sin saber dónde quedan los archivos. Las llaves las arma el servidor (`recordings/<userId>/<uuid>.<ext>`), nunca se usa el nombre que manda el usuario.

| Driver | `STORAGE_DRIVER` | Para qué | URL para descargar |
|---|---|---|---|
| Amazon S3 | `s3` (por defecto) | Desarrollo con AWS y producción | URL firmada de S3 que vence en `FILE_URL_TTL` |
| Disco local | `local` | Desarrollo sin AWS y CI | `/storage/local/<llave>?expires=…&signature=…`, firmada con HMAC y que vence en `FILE_URL_TTL`; sin firma válida o vencida responde 403 |

**Por qué S3.** El audio de una reunión pesa decenas de MB y no cabe en la base de datos ni en el disco de un contenedor que se reinicia. S3 lo guarda con durabilidad de 11 nueves, cobra por GB usado, deja el bucket totalmente privado y entrega URLs firmadas que vencen, así el archivo nunca queda público. Además, Amazon Transcribe lee el audio directo del bucket. El driver `local` existe para correr el API y el CI sin cuenta de AWS; con él la transcripción y la URL de subida directa responden 503 porque Transcribe solo lee de S3.

**Crear el bucket privado paso a paso** (consola de AWS, región `us-east-1`):

1. S3 → *Create bucket*, nombre `recall-audio-dev` (o el tuyo), región **us-east-1**.
2. *Object Ownership*: **ACLs disabled**. *Block Public Access*: deja **las cuatro casillas marcadas**. El bucket nunca es público.
3. *Default encryption*: **SSE-S3** (Amazon S3 managed keys). *Bucket Versioning*: desactivado.
4. Crea el bucket. En *Permissions* → *CORS* pega [docs/aws/s3-cors.json](docs/aws/s3-cors.json) (cambia `AllowedOrigins` por los dominios del cliente).
5. IAM → *Users* → *Create user* `recall-api-dev`, sin acceso a la consola. *Add permissions* → *Create inline policy* → JSON y pega [docs/aws/iam-policy.json](docs/aws/iam-policy.json), cambiando `<ACCOUNT_ID>` por tu número de cuenta y el bucket si usaste otro nombre. Son solo los permisos que usa el API.
6. En el usuario, *Security credentials* → *Create access key* → *Application running outside AWS*. Copia las llaves a tu `.env` local (**nunca** al repositorio ni a un issue) y usa `STORAGE_DRIVER=s3` y `S3_BUCKET=recall-audio-dev`. Nunca uses las llaves del usuario root.

**Sin AWS (desarrollo o CI).** Con `STORAGE_DRIVER=local` los archivos se guardan en `LOCAL_STORAGE_DIR` (por defecto `uploads/`, ignorada por git) y se sirven con URLs firmadas que vencen. Las llaves con `..` o rutas absolutas se rechazan.

**CORS del API.** Solo los orígenes de `CORS_ORIGINS` pueden llamar al API desde un navegador (por defecto `APP_URL`); a otro origen no se le manda `Access-Control-Allow-Origin`.

### Subida de archivos (multipart)

El archivo pasa por el API con `multipart/form-data`, se valida y se guarda con [storage.service](src/services/storage.service.ts). Los tipos y los máximos están en **un solo lugar**, [src/config/files.ts](src/config/files.ts), y de ahí los toman multer, la validación y Swagger.

| Endpoint | Campo | Tipos permitidos | Máximo | Permiso |
| --- | --- | --- | --- | --- |
| `PUT /recordings/:id/audio` | `audio` | mp3, wav, m4a, ogg, webm, flac | `MAX_AUDIO_BYTES` (25 MB) | Dueño o `ADMIN`, con correo verificado |
| `PUT /users/:id/avatar` | `avatar` | png, jpeg, webp | `MAX_AVATAR_BYTES` (2 MB) | El mismo usuario o `ADMIN` |

- **Validación por contenido:** multer guarda el archivo en memoria (`memoryStorage`, nunca en el disco del servidor) con `limits.fileSize`, y `file-type` revisa los primeros bytes. No se confía en la extensión ni en el `Content-Type` del cliente: un `.exe` renombrado a `.png` se rechaza con 422.
- **Nombre generado por el servidor:** `recordings/<userId del dueño>/<uuid>.<ext detectada>` y `avatars/<userId>/<uuid>.<ext>`. El nombre original solo se guarda como dato (`originalName`).
- **Reemplazo:** si ya había archivo, primero se guarda el nuevo y después se borra el anterior del almacenamiento y de la BD. Si falla la BD, se borra el archivo nuevo.
- **Audio:** con la grabación en `PROCESSING` responde 409. Al reemplazarlo se borra la transcripción anterior y la grabación vuelve a `UPLOADED`; los resúmenes se quedan. La `s3Key` de la grabación apunta al nuevo audio, así que `POST /recordings/:id/process` funciona igual.
- **Respuesta 201** con `{ id, originalName, mimeType, sizeBytes, url, createdAt }`; `url` es una URL firmada que vence en `FILE_URL_TTL`. La `key` interna nunca se regresa.
- **Log** `info` "File uploaded" o "File replaced" con `reqId`, `fileId`, `kind` y `sizeBytes`, sin URLs firmadas.
- La subida directa a S3 con URL firmada (`POST /recordings/upload-url`) se queda como alternativa para archivos grandes.

| Caso | Status | `code` |
| --- | --- | --- |
| Excede el tamaño | 413 | `FILE_TOO_LARGE` |
| Tipo no permitido o contenido que no coincide | 422 | `INVALID_FILE_TYPE` |
| Falta el archivo, viene en otro campo o hay más de uno | 400 | `FILE_REQUIRED` |
| El almacenamiento falla | 502 / 503 / 504 | `EXTERNAL_SERVICE_*` |

Los `MulterError` (`LIMIT_FILE_SIZE`, `LIMIT_UNEXPECTED_FILE`, etc.) se traducen en [errorHandler.ts](src/middlewares/errorHandler.ts) y nunca llegan como 500.

```bash
curl -X PUT http://localhost:3000/api/v1/recordings/$ID/audio -H "Authorization: Bearer $TOKEN" -F "audio=@reunion.mp3"
curl -X PUT http://localhost:3000/api/v1/users/$USER_ID/avatar -H "Authorization: Bearer $TOKEN" -F "avatar=@foto.png"
```

### Consulta, descarga y eliminación de archivos

Cada entidad trae su archivo con `{ id, originalName, mimeType, sizeBytes, url, createdAt }` (nunca la llave interna): `GET /recordings` y `GET /recordings/:id` traen `audioFile`, y `GET /users/:id` y `GET /auth/me` traen `avatar` (`null` si no tiene). La `url` es la ruta del API que sirve el archivo, no la del bucket.

| Archivo | Acceso | Ruta | Por qué |
| --- | --- | --- | --- |
| Foto de perfil (`AVATAR`) | **Público**, sin sesión | `GET /users/:id/avatar` → 302 a una URL firmada corta (`Cache-Control: public, max-age=60`) | Se muestra en el encabezado y en cualquier `<img>`; no revela nada privado |
| Audio de la grabación (`RECORDING_AUDIO`) | **Privado**: dueño o `ADMIN` (401 sin sesión, 403 si es de otro, 404 si no existe) | `GET /recordings/:id/audio` → 302 a una URL firmada de `FILE_URL_TTL` (`Cache-Control: private, no-store`) | Es la voz de una reunión o clase: nunca hay una URL pública permanente |

- El bucket es privado en los dos casos: lo público es la **ruta** del avatar, no el objeto. Abrir la URL del objeto sin firma da `AccessDenied`, y la firma deja de servir después de `FILE_URL_TTL`.
- El audio se manda con `Content-Disposition: inline` (para el reproductor) o `attachment` con `?download=true`, y con su `Content-Type`.
- `DELETE /recordings/:id/audio` (dueño o `ADMIN`; 409 si está en `PROCESSING`) y `DELETE /users/:id/avatar` (el mismo usuario o `ADMIN`) borran el archivo del almacenamiento y su `FileAsset`; después el `GET` responde 404. Cada borrado deja un log `info` "File deleted" con `reqId` y `fileId`.
- En las vistas, el encabezado muestra el avatar y el detalle de la grabación tiene un reproductor `<audio>` y un enlace de descarga. La vista usa `/recordings/:id/audio` con la cookie de sesión.

### Servicio de terceros: Amazon Transcribe y Claude en Amazon Bedrock

**Cuál y para qué.** Recall consume dos servicios de AWS que le dan algo que no podría hacer solo: **Amazon Transcribe** convierte el audio en texto separado por hablante y **Claude Haiku 4.5 en Amazon Bedrock** genera el resumen con la plantilla elegida. El API no reenvía sus respuestas tal cual: valida el JSON de Transcribe, lo convierte en una `Transcription` con sus segmentos, y guarda el texto de Claude como un `Summary`.

| Endpoint del API | Servicio | Qué se envía | Qué se guarda |
| --- | --- | --- | --- |
| `POST /recordings/:id/process` | Transcribe (y S3) | La ubicación del audio en S3 (`s3://bucket/recordings/<userId>/<uuid>.mp3`), el idioma y la separación por hablantes | Nada todavía: la grabación pasa a `PROCESSING` |
| Sondeo en segundo plano y `GET /recordings/:id` | Transcribe (y S3) | El nombre del trabajo | La `Transcription` (texto y segmentos) y la grabación pasa a `DONE` o `FAILED` |
| `POST /recordings/:id/summarize` | Bedrock | El texto de la transcripción con hablantes y tiempos, y el prompt de la plantilla | El `Summary` |

**Un solo módulo por servicio.** [src/services/transcribe.client.ts](src/services/transcribe.client.ts) (`startJob`, `getJob` y `readResult`) y [src/services/bedrock.client.ts](src/services/bedrock.client.ts) (`summarize`) son los únicos que crean el cliente y arman las llamadas al SDK. [src/services/external.ts](src/services/external.ts) mide cada llamada y traduce sus errores. Los controladores y servicios solo llaman a esas funciones.

**Tiempo límite y reintentos.** Cada llamada tiene un tiempo límite configurable: `TRANSCRIBE_TIMEOUT_MS`, `S3_TIMEOUT_MS` y `BEDROCK_TIMEOUT_MS`. Los errores temporales se reintentan con espera (`AWS_MAX_ATTEMPTS` y `BEDROCK_MAX_RETRIES`).

**Qué pasa si falla.** El API no truena: responde con el formato de error de siempre y un `code` que el cliente puede distinguir. La respuesta **nunca** incluye el mensaje, el stack ni las credenciales del servicio.

| Caso | Status | `code` | Ejemplos |
| --- | --- | --- | --- |
| El servicio respondió con un error o con una respuesta inválida | 502 | `EXTERNAL_SERVICE_ERROR` | Llave inválida, sin permisos, JSON de Transcribe incompleto, resumen vacío |
| El servicio no está disponible | 503 | `EXTERNAL_SERVICE_UNAVAILABLE` | No responde (conexión rechazada), saturado (throttling), sin credenciales o `S3_BUCKET` vacío |
| El servicio no respondió a tiempo | 504 | `EXTERNAL_SERVICE_TIMEOUT` | Pasó `TRANSCRIBE_TIMEOUT_MS`, `S3_TIMEOUT_MS` o `BEDROCK_TIMEOUT_MS` |

```json
{ "error": { "message": "Amazon Bedrock did not respond in time", "code": "EXTERNAL_SERVICE_TIMEOUT", "requestId": "…" } }
```

Cada falla queda en el log (nivel `error`) con el `reqId` de la petición, el servicio (`provider`: `transcribe`, `bedrock` o `s3`), la operación, la duración y el nombre del error, **sin credenciales**:

```
ERROR: External service call failed {"reqId":"…","provider":"bedrock","operation":"InvokeModel","durationMs":491,"status":504,"code":"EXTERNAL_SERVICE_TIMEOUT","errorName":"APIConnectionTimeoutError"}
```

En el sondeo en segundo plano no hay petición: la línea lleva el `recordingId` en lugar del `reqId`, y la grabación sigue en `PROCESSING` para el siguiente intento.

**Cómo probar las fallas** (cambia el `.env` y reinicia el API):

| Cambio en el `.env` | Resultado esperado |
| --- | --- |
| `AWS_SECRET_ACCESS_KEY` con un valor inventado | `process` y `summarize` responden 502 `EXTERNAL_SERVICE_ERROR` |
| `BEDROCK_TIMEOUT_MS=1` | `summarize` responde 504 `EXTERNAL_SERVICE_TIMEOUT` |
| `TRANSCRIBE_TIMEOUT_MS=1` | `process` responde 504 `EXTERNAL_SERVICE_TIMEOUT` |
| `BEDROCK_BASE_URL=http://localhost:9` | `summarize` responde 503 `EXTERNAL_SERVICE_UNAVAILABLE` |
| `S3_BUCKET=` (vacía) | Los endpoints de AWS responden 503 `EXTERNAL_SERVICE_UNAVAILABLE` |

**Paso a paso para probarlo con tu cuenta de AWS.** Los dos servicios se pagan por uso y la capa gratuita de AWS cubre las pruebas del proyecto; un resumen con Claude Haiku cuesta fracciones de centavo.

1. Crea una cuenta en <https://aws.amazon.com/free> (pide una tarjeta, pero la capa gratuita cubre las pruebas). Trabaja en la región **us-east-1 (N. Virginia)**.
2. **Habilita Claude Haiku 4.5 en Bedrock:** en la consola de Amazon Bedrock, abre el catálogo de modelos (*Model catalog*), busca *Claude Haiku 4.5* de Anthropic y solicita el acceso. La primera vez, Anthropic pide un formulario corto de uso. Espera a que diga *Access granted*.
3. **Crea un usuario de IAM solo para el API** (nunca uses las llaves de la cuenta principal): en IAM → *Users* → *Create user*, sin acceso a la consola, y adjúntale la política de [docs/aws/iam-policy.json](docs/aws/iam-policy.json) (ver [Almacenamiento de archivos](#almacenamiento-de-archivos)).
4. En el usuario, *Security credentials* → *Create access key* (tipo *Application running outside AWS*) y copia las dos llaves.
5. En tu `.env`: `AWS_REGION=us-east-1`, `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY` con las llaves del paso 4, `S3_BUCKET` con tu bucket y, si quieres, los tiempos límite. `BEDROCK_MODEL_ID` ya trae el perfil de Claude Haiku 4.5.
6. Reinicia el API y sigue el flujo de arriba: subir el audio, `process`, esperar `DONE` y `summarize`. En la BD quedan la `Transcription` y el `Summary`.

**Infraestructura.** El bucket (`recall-audio-dev`, `us-east-1`) es privado (Block Public Access), cifrado con SSE-S3 y tiene CORS que permite `PUT` desde `http://localhost:3000`; para otro dominio hay que agregarlo al CORS del bucket. El usuario de AWS necesita `s3:PutObject`, `s3:GetObject` y `s3:DeleteObject` sobre el bucket, `transcribe:StartTranscriptionJob` y `transcribe:GetTranscriptionJob`, y `bedrock:InvokeModel` sobre el perfil de inferencia **y** sobre el modelo base (`arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0`): con solo el perfil, Bedrock responde acceso denegado. Es la política de `recall-api-dev`, en [docs/aws/iam-policy.json](docs/aws/iam-policy.json). Claude Haiku 5.5 no está disponible en la cuenta todavía; cuando lo esté basta con cambiar `BEDROCK_MODEL_ID`.

## Tiempo real (Socket.IO)

Socket.IO corre en el **mismo puerto** que el API: [src/server.ts](src/server.ts) crea el servidor HTTP con `http.createServer(app)` y [src/realtime/io.ts](src/realtime/io.ts) monta Socket.IO encima con `initRealtime(httpServer)`. Ese módulo es el único que crea el `Server`; el resto del código lo pide con `getIo()`. El CORS es el mismo del API (`CORS_ORIGINS`, con credenciales).

**Autenticación.** Cada conexión pasa por un middleware (`io.use`) que toma el token de `socket.handshake.auth.token` (con o sin `Bearer `) o, si no viene, de la cookie `recall_session` de las vistas. Lo valida con **la misma función que `requireAuth`** (`userFromToken` en [src/middlewares/auth.ts](src/middlewares/auth.ts)): firma HS256, vencimiento y que el usuario siga existiendo en la BD.

| Caso | Resultado |
| --- | --- |
| Sin token, token inválido o alterado, token expirado o usuario borrado | `connect_error` con `message: "No autorizado"` y `data: { code: "UNAUTHORIZED" }` |
| Token válido | Conecta; el socket entra a la room `user:<id>` y, si es `ADMIN`, también a `role:admin` |

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:3000", { auth: { token: accessToken } });
socket.on("connect", () => console.log("conectado", socket.id));
socket.on("connect_error", (err) => console.log(err.message, err.data?.code));
```

Desde las vistas no hace falta mandar el token: el navegador ya manda la cookie `recall_session`.

**Logs.** Cada conexión y desconexión queda en `info` con `userId` y `socketId` ("Socket connected" / "Socket disconnected"); un rechazo queda en `warn` con el motivo ("Missing token", "Invalid token", "Token expired", "User not registered"). El token nunca se escribe en el log, y la firma de las URLs firmadas (`signature`, `X-Amz-Signature`) sale como `[Redacted]` en el log de peticiones.

### Probar el tiempo real

[scripts/socket-demo.ts](scripts/socket-demo.ts) inicia sesión con un usuario del seed, se conecta con el token, hace `recording:join` y escribe en la consola cada evento que llega.

```bash
npm run socket:demo
npm run socket:demo -- --email sebastian@recall.app --recording 22222222-2222-4222-8222-000000000001
npm run socket:demo -- --no-token
npm run socket:demo -- --bad-token
```

Por defecto entra como Mariana a "Clase de Cálculo" (`22222222-…-000000000007`, que el seed deja con audio). Con el demo abierto, en otra terminal o en Postman sube un audio, procesa la grabación o crea un resumen, y en la consola aparecen `recording:file`, `recording:status` (`PROCESSING` → `DONE`) y `summary:created`. `--no-token` y `--bad-token` muestran el `connect_error` con `code: UNAUTHORIZED`; `--email ana.lopez@recall.app` muestra el `FORBIDDEN` de `recording:join` con una grabación ajena. `--url` cambia la dirección del API (por defecto `APP_URL`).

```
[20:51:00] Sesión iniciada como Mariana Torres (USER)
[20:51:00] Conectado (socket mMxuAJIqnZtmAcM4AAAB)
[20:51:00] recording:join 22222222-2222-4222-8222-000000000007 → {"ok":true}
[20:51:04] recording:file {"recordingId":"22222222-2222-4222-8222-000000000007","action":"replaced"}
[20:51:04] summary:created {"recordingId":"22222222-2222-4222-8222-000000000007","summaryId":"b35a05fc-…","template":"CLASS"}
```

### Eventos y rooms

| Evento | Dirección | Quién lo recibe o lo envía | Disparado por | Contenido |
| --- | --- | --- | --- | --- |
| `recording:status` | servidor → cliente | `user:<dueño>`, `recording:<id>` y `role:admin` | `process` (→ `PROCESSING`), el fin del trabajo de Transcribe en el sondeo en segundo plano (→ `DONE` / `FAILED`) y subir audio nuevo (→ `UPLOADED`) | `{ recordingId, status, errorMessage? }` |
| `summary:created` | servidor → cliente | igual | `POST /recordings/:id/summarize`, `POST /summaries` y la vista | `{ recordingId, summaryId, template }` |
| `recording:file` | servidor → cliente | igual | subir, reemplazar o borrar el audio | `{ recordingId, action }` (`uploaded`, `replaced`, `deleted`) |
| `recording:join` / `recording:leave` | cliente → servidor | el dueño o un `ADMIN` | — | `{ recordingId }` → ack `{ ok: true }` o `{ ok: false, code }` |

- Los eventos salen de [src/realtime/notifications.ts](src/realtime/notifications.ts) (`notifyRecordingStatus`, `notifySummaryCreated`, `notifyRecordingFile`), que se llaman desde los **servicios** (`transcription.service`, `summary.service`, `file.service`) **después** de guardar en la BD. Los nombres y payloads están tipados en [src/realtime/events.ts](src/realtime/events.ts).
- Se emiten a las tres rooms en una sola llamada (`io.to([...])`), así un socket que está en varias recibe el evento **una vez**. Nunca se usa `io.emit` a todos.
- Los payloads solo llevan ids, estado y plantilla: ni correos, ni tokens, ni llaves del almacenamiento.
- `recording:join` ([src/realtime/rooms.ts](src/realtime/rooms.ts)) valida el id con zod y el permiso con `assertCanAccess`, las mismas reglas del API: `INVALID_ID`, `NOT_FOUND` o `FORBIDDEN`.
- El estado completo sigue en REST: al reconectar, el cliente vuelve a pedir `GET /recordings/:id`.
- **Vista de detalle:** ya no se recarga cada 10 s. [public/js/recording-live.js](public/js/recording-live.js) se conecta con la cookie, hace `recording:join` y, con cada evento, vuelve a pedir la página y reemplaza solo las secciones que cambian (estado, transcripción, resúmenes o audio), sin cortar el reproductor. Muestra "en vivo" o "sin conexión".

```js
socket.emit("recording:join", { recordingId }, (ack) => console.log(ack)); // { ok: true } | { ok: false, code: "FORBIDDEN" }
socket.on("recording:status", ({ recordingId, status }) => console.log(recordingId, status));
socket.on("summary:created", ({ summaryId, template }) => console.log(summaryId, template));
```

## Correo

El API manda correos con [nodemailer](https://nodemailer.com). En desarrollo se usa **Mailpit**, un servidor SMTP de pruebas que no necesita cuenta y guarda los correos para verlos en el navegador.

1. `docker compose up -d` levanta Mailpit junto con la base de datos (SMTP en el puerto `1025`, web en el `8025`).
2. En tu `.env` deja los valores de `.env.example`: `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, `SMTP_USER` y `SMTP_PASS` vacías, `MAIL_FROM` y `APP_URL=http://localhost:3000` (cámbialo si el API corre en otra dirección o puerto, porque de ahí salen los enlaces de los correos).
3. Abre <http://localhost:8025>: ahí aparece cada correo con su versión HTML y su versión de texto.

Si prefieres Ethereal, Mailtrap o un SMTP real, solo cambian `SMTP_*` y `MAIL_FROM`; el código no se toca.

**Correos del API**

| Correo | Qué lo dispara | A quién le llega |
| --- | --- | --- |
| Verifica tu correo | Registro (`POST /auth/register` o `/register`) y `POST /auth/resend-verification` | Quien se registra |
| Restablece tu contraseña | `POST /auth/forgot-password` (solo si el correo existe) | El dueño de la cuenta |
| Tu resumen está listo | `POST /summaries` | El **dueño de la grabación** (si un administrador crea el resumen, le llega al dueño), solo si su correo está verificado |

El correo "Tu resumen está listo" lleva el título de la grabación, la plantilla (Reunión, Clase o Entrevista), un extracto del contenido y un enlace a `APP_URL/recordings/:id`. Si el dueño no ha verificado su correo no se manda (queda un `info` en el log); si el envío falla, el resumen se crea igual (201).

**Si el envío falla** (por ejemplo, Mailpit apagado), el error no se lanza: la petición responde igual y queda en el log un `warn` `Email not sent` con el tipo de correo, el usuario y el motivo. El log nunca incluye el enlace ni el token.

**Dónde está cada cosa**
- [src/services/mail.service.ts](src/services/mail.service.ts): el único lugar que crea el transporte; una función por correo (`sendVerificationEmail`, `sendPasswordResetEmail`, `sendSummaryReadyEmail`).
- [src/services/mail.templates.ts](src/services/mail.templates.ts): el layout común y el contenido de cada correo.
- [src/lib/appLink.ts](src/lib/appLink.ts): arma los enlaces con `APP_URL`; ningún dominio está escrito en el código.

## Verificación de correo

Al registrarse (por `POST /auth/register` o por la vista `/register`) el usuario queda con `emailVerified: false` y recibe un correo con un enlace `APP_URL/verify-email?token=…`. El token es de un solo uso y vence con `VERIFY_TOKEN_TTL` (24 h por defecto). Si el correo no sale, la cuenta se crea igual (201) y queda un `warn` en el log.

- **Verificar:** abrir el enlace (vista `GET /verify-email`) o `POST /auth/verify-email` con `{ "token": "…" }`. Token inválido, expirado o ya usado → 400 con un mensaje claro (`Invalid token`, `Token expired` o `Token already used`).
- **Reenviar:** `POST /auth/resend-verification` (con sesión) invalida el enlace anterior y manda uno nuevo. Si el correo **ya está verificado responde 200 sin enviar nada** (`Email already verified`). En las vistas, el aviso amarillo de arriba trae el botón "Reenviar enlace".
- **Google:** los usuarios que entran con Google quedan verificados, porque Google ya exige `email_verified`.

**Qué puede hacer un usuario sin verificar.** Iniciar sesión, leer y editar sus datos, y ver, editar y borrar sus grabaciones. **No puede subir ni procesar audio** (`POST /recordings/upload-url`, `POST /recordings`, `POST /recordings/:id/process` y `POST /recordings/:id/summarize`): el middleware `requireVerifiedEmail` ([src/middlewares/authorize.ts](src/middlewares/authorize.ts)) responde 403:

```json
{ "error": { "message": "Verifica tu correo para realizar esta acción", "code": "EMAIL_NOT_VERIFIED", "requestId": "…" } }
```

## Recuperar contraseña

1. **Pedir el enlace:** `POST /auth/forgot-password` con `{ "email": "…" }` (o la vista `/forgot-password`, a la que lleva el enlace "¿Olvidaste tu contraseña?" del login). **Siempre responde 200** con `"Si el correo está registrado, recibirás un enlace"`, exista o no el correo, y no espera el envío: ni la respuesta ni su tiempo revelan qué correos están registrados. Si el correo existe, manda un enlace `APP_URL/reset-password?token=…` de un solo uso que vence con `RESET_TOKEN_TTL` (1 h por defecto). Pedir otro enlace invalida el anterior.
2. **Guardar la contraseña nueva:** `POST /auth/reset-password` con `{ "token": "…", "password": "…" }`, o el formulario de la vista `GET /reset-password?token=…`. La contraseña sigue las mismas reglas que el registro (8 a 72 caracteres). Token inválido, expirado o ya usado → 400. Después del cambio, la contraseña anterior ya no sirve para iniciar sesión.

- **Usuarios de Google:** quien entra solo con Google no tiene contraseña; este mismo flujo le permite **crear** una.
- Restablecer la contraseña también deja el correo verificado, porque abrir el enlace prueba que el correo es suyo.
- Las sesiones que ya estaban abiertas siguen válidas hasta que vencen (`JWT_EXPIRES_IN`).
- Si el correo no sale, queda un `warn` en el log; el log nunca incluye el token ni la contraseña.

## Login con Google

Flujo OAuth 2.0 / OpenID Connect (código de autorización) que usa la **misma sesión** que el login con contraseña: al terminar, el API guarda el mismo JWT en la cookie `recall_session`, así que los permisos son idénticos.

**Configuración.** En [Google Cloud Console → Credenciales](https://console.cloud.google.com/apis/credentials) crea un *OAuth client ID* de tipo **Aplicación web** y agrega como *URI de redireccionamiento autorizado* exactamente el valor de `GOOGLE_CALLBACK_URL`. Luego pon en tu `.env`:

```env
GOOGLE_CLIENT_ID=<id de cliente>
GOOGLE_CLIENT_SECRET=<secreto del cliente>
GOOGLE_CALLBACK_URL=http://localhost:3000/google_confirm
```

La ruta del callback se toma de `GOOGLE_CALLBACK_URL` (no está escrita en el código): si cambias la URL, cambia solo el `.env` y el URI autorizado en Google. Las credenciales nunca se suben al repositorio.

| Ruta | Qué hace |
| --- | --- |
| `GET /auth/google` | Genera `state` y `nonce`, los guarda en una cookie `httpOnly` de 10 minutos y redirige a Google. Aparece como botón **Continuar con Google** en `/login` |
| `GET <ruta de GOOGLE_CALLBACK_URL>` (por defecto `/google_confirm`) | Verifica `state`, cambia el código por el `id_token` y valida emisor, audiencia, vigencia, `nonce` y que el correo esté **verificado** por Google. Abre la sesión y redirige a `/` |

- **Vinculación por correo verificado:** si ya existe un usuario con ese correo (registrado con contraseña, sin importar mayúsculas), entra a esa cuenta; si no, se crea sin contraseña y con el **rol por defecto `USER`**. El rol nunca viene de Google. Un correo no verificado se rechaza.
- **Errores:** si el usuario cancela, el `state` no coincide, el correo no está verificado o Google rechaza el código, se vuelve a `/login` con un mensaje claro.
- Un usuario creado con Google no tiene contraseña, así que `POST /auth/login` le responde 401.

## Documentación del API (Swagger)

Con el API corriendo:

- **<http://localhost:3000/docs>**: documentación interactiva (Swagger UI). Es pública.
- **<http://localhost:3000/docs/openapi.json>**: la especificación OpenAPI 3 en JSON (sirve para importarla en Postman u otras herramientas).

**Probar rutas protegidas desde `/docs`.** Haz login en `POST /auth/login` con un usuario del seed, copia `data.accessToken`, haz clic en **Authorize** y pégalo (sin escribir `Bearer`). Swagger UI recuerda el token aunque recargues la página. Después, **Try it out** en cualquier ruta protegida.

**Cómo está armada.** La especificación se genera al arrancar con `swagger-jsdoc`:

- [src/docs/swagger.ts](src/docs/swagger.ts): la configuración general (`info`, `servers`, `tags` por módulo, `securitySchemes.bearerAuth`) y las rutas `/docs` y `/docs/openapi.json`.
- [src/docs/schemas.ts](src/docs/schemas.ts): todo lo que se repite, definido una sola vez y reutilizado con `$ref`:
  - `components/schemas`: los modelos (`User`, `Session`, `Recording`, `Transcription`, `Summary`, enums), el formato de error (`Error`, con `code` opcional), los modelos con las relaciones que incluye cada respuesta (`RecordingDetail`, `UserWithRecordings`…), los bodies de entrada (`CreateRecordingInput`, `UpdateSummaryInput`…) con las restricciones de los esquemas zod, y las envolturas `{ data, message }` (`RecordingEnvelope`, `SummaryListEnvelope`…). `User` nunca incluye la contraseña.
  - `components/parameters`: el `id` de la ruta y los filtros de los listados.
  - `components/responses`: los errores comunes (`BadRequest`, `Unauthorized`, `Forbidden`, `NotFound`, `Conflict`), `NoContent` (204) y `RecordingForbidden` (403 por grabación ajena o por `EMAIL_NOT_VERIFIED`).
- Cada endpoint se documenta con un comentario `/** @openapi ... */` junto a su ruta, en el archivo de rutas de su módulo ([src/routes/](src/routes/)). Así, quien cambia una ruta ve su documentación. Las rutas protegidas declaran `security: [{ bearerAuth: [] }]`; las públicas, `security: []`. Cada descripción dice quién puede usar la ruta (`USER`, `ADMIN`, dueño o correo verificado), igual que la tabla de [Roles y permisos](#roles-y-permisos), y cada respuesta lleva su código real (200, 201, 202, 204, 400, 401, 403, 404 y 409).

**Qué está documentado.** Todas las rutas del API (auth, users, recordings, transcriptions y summaries), los tres health checks y el login con Google. `servers` trae primero `APP_URL` + `/api/v1`: en producción *Try it out* llama a la URL pública. Las dos rutas de Google (`GET /auth/google` y el callback, que sale de `GOOGLE_CALLBACK_URL`) están fuera de `/api/v1` y solo **redirigen (302)**: se abren en el navegador, no con *Try it out*.

**Si cambias una ruta, actualiza su comentario `@openapi`.** La documentación debe coincidir con lo que responde el API: si un campo, ruta o código no existe, no va en ella. Redocly ignora cinco advertencias que no aplican (las rutas de Google no tienen 2xx ni 4xx y `/health` no tiene 4xx) en [.redocly.lint-ignore.yaml](.redocly.lint-ignore.yaml).

`swagger-jsdoc` busca los comentarios en `src/routes/*.ts` con `npm run dev` y en `dist/routes/*.js` después de `npm run build` (el `tsconfig.json` no usa `removeComments`). Con `failOnErrors`, un comentario con YAML inválido detiene el arranque en lugar de desaparecer de `/docs`. El CI valida la especificación con [Redocly CLI](https://redocly.com/docs/cli/) en cada push.

## Logs

El API usa **[pino](https://getpino.io)**. Hay un solo logger, configurado en [src/lib/logger.ts](src/lib/logger.ts) y reutilizado en todo el proyecto; en `src/` no hay `console.log` (ESLint lo marca como error con `no-console`; el seed sí puede usarlo).

**Qué se registra**

- **Una línea por petición** ([src/middlewares/requestLogger.ts](src/middlewares/requestLogger.ts), con `pino-http`): método, ruta, código de respuesta y duración en ms (`responseTime`). Por ejemplo `GET /api/v1/recordings 200 12ms`.
- **Id de petición:** se toma del encabezado `X-Request-Id` si viene (hasta 128 caracteres: letras, números, `_`, `.`, `:` o `-`) o se genera con `crypto.randomUUID()`. Aparece como `reqId` en todas las líneas de esa petición, se regresa en el encabezado `X-Request-Id` de la respuesta y en el campo `requestId` de los errores (`{ "error": { "message", "details?", "code?", "requestId" } }`). Así un error que reporta un usuario se encuentra en el log.
- **Errores:** el middleware de errores escribe los errores inesperados (500) con su stack y su `reqId`. La respuesta nunca incluye el stack.
- **Eventos:** arranque del servidor, registro de usuarios (con contraseña o con Google), logins fallidos y la falta de conexión a la base de datos al arrancar.

**Niveles**

| Nivel | Cuándo |
| --- | --- |
| `fatal` | El API no puede arrancar (sin conexión a la base de datos) |
| `error` | Fallas: respuestas 5xx y errores inesperados, con stack |
| `warn` | Lo sospechoso o recuperable: respuestas 4xx, login fallido, login con Google rechazado |
| `info` | Eventos importantes: arranque, usuario registrado, cada petición 2xx/3xx |
| `debug` | Detalle de desarrollo: por qué se rechazó una petición (detalles de validación, error de Prisma traducido) |

El nivel se cambia con `LOG_LEVEL` en el `.env` (por defecto `info`); por ejemplo `LOG_LEVEL=debug npm run dev` muestra también el detalle de cada 4xx.

**Formato.** Con `NODE_ENV=production` cada evento es una línea JSON (`{"level":"info","time":"...","reqId":"...","msg":"GET /health 200 1ms",...}`), lista para un servicio de logs. En desarrollo sale en formato legible con `pino-pretty`, una línea por evento.

**Qué nunca se registra.** El logger tiene `redact` configurado: los campos `password`, `passwordHash`, `token`, `accessToken`, `authorization` y `cookie` (y los encabezados `Authorization`, `Cookie` y `Set-Cookie`) se escriben como `[Redacted]`. Además, la línea de cada petición no incluye encabezados ni body, y en la URL se ocultan los valores de `token`, `code` y `state` (`/verify-email?token=[Redacted]`). El CI corre la colección completa y revisa que el log no contenga la contraseña del seed ni ningún JWT.

## Colección de peticiones

[docs/api.postman_collection.json](docs/api.postman_collection.json): en Postman, **Import** → selecciona el archivo.

- Carpetas por módulo: Health, Auth, Users, Recordings, Servicio de terceros, Transcriptions, Summaries, Permisos, Archivos y Errores generales, más una carpeta por cada flujo de correo (ver abajo). En total son **173 peticiones**.
- **Archivos:** sube, reemplaza, consulta (el archivo dentro de la grabación, del usuario y de `/auth/me`), descarga (302 a la URL firmada y el archivo con su `Content-Type` y `Content-Disposition`), elimina y comprueba el 404 después, para el audio y para el avatar. Errores: muy grande (413), tipo no permitido (422), `.exe` renombrado a `.png` (422), sin archivo o en otro campo (400), sin sesión (401) y archivo ajeno (403). Los archivos de prueba están en [docs/postman-files/](docs/postman-files): en Postman elige esa carpeta como *working directory* (Settings → General) y con newman usa `--working-dir`. Necesita `STORAGE_DRIVER=local` o S3 configurado.
- **Servicio de terceros:** `process`, `summarize` y la subida directa a S3 con sus errores. Sin AWS (como en el CI) aceptan 503 `EXTERNAL_SERVICE_UNAVAILABLE`; con AWS, el 201/202 o el error del servicio.
- **Verificación de correo, Recuperar contraseña y Correo del proyecto (resumen listo):** el token solo viaja en el correo, así que estas carpetas **necesitan Mailpit** (`docker compose up -d`) y lo leen por su API (variable `{{mailpitUrl}}`, por defecto `http://localhost:8025`). Registran un usuario nuevo, leen su correo, usan el enlace y comprueban los casos de error: token inexistente, token ya usado, enlace anterior invalidado por un reenvío, `forgot-password` con correo inexistente (mismo 200 genérico), contraseña débil, la contraseña anterior que deja de servir, y la acción sin verificar (403 `EMAIL_NOT_VERIFIED`, con Laura del seed). El usuario que crean se borra al final de la carpeta Recuperar contraseña. El token expirado no se puede probar en la colección: pon `VERIFY_TOKEN_TTL=5s`, pide un enlace, espera y ábrelo (responde 400 `Token expired`).
- Las contraseñas de los usuarios del seed salen de la variable `{{seedPassword}}` del entorno. Las peticiones usan el token de `{{adminToken}}`; la carpeta Permisos prueba 401 y 403 con `{{userToken}}`. Las dos variables se llenan solas: las peticiones de login de la carpeta Auth guardan el `accessToken` del admin (`adminToken`) y de Ana López (`userToken`), así que hay que correr la carpeta Auth antes que las demás (Run collection ya lo hace en orden).
- Al menos una petición por endpoint, más los casos de error: cuerpo inválido, id inexistente, id mal formado, duplicado (409), JSON mal formado y ruta inexistente.
- Casos de seguridad: registro con `role: "ADMIN"` (400), login sin contraseña (400), la misma respuesta para contraseña incorrecta y correo inexistente, la contraseña nunca aparece en las respuestas, sin token (401) y tokens alterados (401): `sub` cambiado, firma modificada, `alg: none` y firmado con otra clave. Los tokens alterados se generan en el *pre-request* a partir de un token real.
- **Token expirado:** no se puede automatizar en la colección. Para probarlo, pon `JWT_EXPIRES_IN=5s` en el `.env`, reinicia el API, inicia sesión, espera 5 segundos y repite la petición: responde 401 `Token expired`.
- La URL base es la variable de colección `{{baseUrl}}` (por defecto `http://localhost:3000`). Si cambias el puerto, cambia solo esa variable.
- Las variables `userId`, `recordingId`, `transcriptionId` y `summaryId` apuntan a registros del seed; `newUserId`, `newRecordingId`, etc. se llenan solas al crear recursos.
- Cada petición trae pruebas del status esperado. Para correr toda la colección en orden: **Run collection** en Postman, o desde la terminal:

```bash
npx newman run docs/api.postman_collection.json -e docs/postman/local.postman_environment.json --working-dir docs/postman-files
```

**Entornos.** [docs/postman/](docs/postman) trae dos entornos, sin tokens guardados (los tokens los llena la carpeta Auth al correr):

| Entorno | `baseUrl` | `env` | `seedPassword` | Mailpit |
| --- | --- | --- | --- | --- |
| `local.postman_environment.json` | `http://localhost:3000` | `local` | `Recall2026!` (la del seed) | `mailpitUrl=http://localhost:8025` |
| `production.postman_environment.json` | La URL pública de CloudFront | `production` | La contraseña de los usuarios de prueba de producción (ver la sección de producción) | No existe |

Con `env=production`, las carpetas **Verificación de correo**, **Recuperar contraseña** y **Correo del proyecto** se saltan (`pm.execution.skipRequest()` en el *pre-request* de cada carpeta), porque leen los tokens de los correos desde Mailpit, que en producción no existe. Solo corren las de Laura (usuaria sin verificar del seed), que no necesitan correo. Todo lo demás corre igual que en local, con las mismas respuestas de error (400, 401, 403, 404, 409, 413 y 422), y la colección borra lo que crea: después de correrla, la base de datos y el almacenamiento quedan con las mismas filas y archivos que antes.

```bash
npx newman run docs/api.postman_collection.json -e docs/postman/production.postman_environment.json --working-dir docs/postman-files
```

El CI corre la colección con `STORAGE_DRIVER=local`, así la carpeta Archivos pasa sin credenciales de AWS.

## Vistas

Hechas con Handlebars ([express-handlebars](https://github.com/express-handlebars/express-handlebars)) y servidas por el mismo API, fuera de `/api/v1`. Las plantillas están en [views/](views/) y el CSS en [public/](public/).

| Ruta | Vista |
| --- | --- |
| `GET /` | Inicio: conteo de cada tabla y últimas grabaciones |
| `GET /recordings` | Listado de grabaciones con su usuario, estado, duración y número de resúmenes; filtro por estado (`?status=DONE`) |
| `GET /recordings/:id` | Detalle: datos de la grabación, usuario, transcripción por hablante y resúmenes. Botones "Transcribir" y "Generar resumen con IA"; se recarga sola mientras está en `PROCESSING` |
| `POST /recordings/upload-url`, `POST /recordings/new` | Los usa el formulario "Subir grabación" de `/recordings` (URL firmada y crear + transcribir) |
| `POST /recordings/:id/process`, `POST /recordings/:id/summarize` | Botones del detalle |
| `GET /users` | Listado de usuarios con su número de grabaciones (solo administradores) |
| `GET /register` · `POST /register` | Crear cuenta (nombre, correo y contraseña). Siempre crea un `USER`, inicia la sesión y redirige a `/`. Muestra errores por campo y 409 si el correo ya existe |
| `GET /login` · `POST /login` · `POST /logout` | Inicio y cierre de sesión de las vistas (con botón de Google si está configurado) |
| `GET /auth/google` · `GET /google_confirm` | Inicio y callback del login con Google |

Todas usan el layout [views/layouts/main.hbs](views/layouts/main.hbs) con la barra de navegación. Los parámetros se validan con el mismo middleware `validate` del API: un id mal formado muestra una página de error 400, y uno inexistente, una página 404.

## Configuración para el cliente

Lo que necesita un cliente (otra app web, una app móvil, Postman o un script) para usar el API de producción. `<URL>` es la URL de CloudFront del último despliegue (ver [Producción](#producción)).

| Qué | Valor |
| --- | --- |
| URL base del API | `<URL>/api/v1` |
| Formato | JSON (`Content-Type: application/json`); las subidas de archivos van como `multipart/form-data` |
| Errores | `{ "error": { "message", "details"?, "code"?, "requestId" } }` con el status HTTP correcto. Ver [Validaciones y errores](#validaciones-y-errores) |
| Sesión | `Authorization: Bearer <accessToken>` |
| Tiempo real | `<URL>` con `wss://` (Socket.IO, ruta por defecto `/socket.io`) |
| Orígenes permitidos (CORS) | `<URL>` y los de la variable `extra_cors_origins` de Terraform |
| Encabezados que el navegador puede leer | `X-Request-Id` (el id de la petición en el log) y `Content-Disposition` |

**Sesión.**

- **Clientes en otro dominio, apps móviles y Postman:** `POST /api/v1/auth/login` con `{ "email", "password" }` devuelve `data.accessToken`; mándalo en cada petición como `Authorization: Bearer <accessToken>`. Vence en una hora (`JWT_EXPIRES_IN=1h`) y no hay *refresh token*: con un 401, vuelve a iniciar sesión.
- **Las vistas web** (mismo origen) usan la cookie `recall_session` que crea `/login`: `HttpOnly`, `Secure` y `SameSite=Lax`. Con `SameSite=Lax` el navegador no la manda en las peticiones `fetch` o XHR que hace otro sitio, así que **un cliente en otro dominio no puede usar la cookie**: debe usar el token. No se cambia a `SameSite=None` porque cualquier sitio podría hacer peticiones con la sesión del usuario (CSRF), y el único cliente que la usa está en el mismo origen.

**Tiempo real.** CloudFront deja pasar WebSockets; el socket se autentica con el mismo token:

```js
import { io } from "socket.io-client";

const socket = io("https://<id>.cloudfront.net", { auth: { token: accessToken } });
socket.on("connect_error", (err) => console.log(err.message, err.data?.code)); // UNAUTHORIZED sin token válido
```

Los eventos y las rooms están en [Tiempo real](#tiempo-real-socketio).

**CORS.** El API solo responde con `Access-Control-Allow-Origin` a los orígenes de `CORS_ORIGINS`; el navegador bloquea las respuestas para cualquier otro. Postman, `curl` y las apps móviles no mandan `Origin` y no les afecta. Socket.IO usa la misma lista.

**Subir audio desde el navegador.** `POST /api/v1/recordings/upload-url` devuelve una URL firmada de S3 y el navegador hace el `PUT` directo al bucket. Por eso el origen del cliente también tiene que estar en el CORS del bucket. Terraform pone la misma lista de orígenes en el API y en el bucket ([infra/production/storage.tf](infra/production/storage.tf)). Un cliente que no es web no lo necesita.

**Agregar el dominio de un cliente nuevo.**

1. En [infra/production/variables.tf](infra/production/variables.tf), agrega el origen a `extra_cors_origins`, con `https://` y sin `/` al final: `default = ["https://app.ejemplo.com"]`.
2. Abre un Pull Request: el workflow **Terraform plan** muestra el cambio en `CORS_ORIGINS` de la task definition y en el CORS del bucket.
3. Al integrarlo en `main`, el job `infra` aplica los dos cambios y el job `deploy` despliega la revisión nueva del API.
4. Comprueba que el origen quedó permitido:

   ```bash
   curl -s -o /dev/null -D - -H "Origin: https://app.ejemplo.com" "$(terraform -chdir=infra/production output -raw app_url)/health" | grep -i access-control-allow-origin
   ```

## Despliegue en AWS

Todo vive en `us-east-1`, lleva las etiquetas `Project=recall` y `ManagedBy=Terraform`, y está definido con **Terraform** en [infra/](infra/). Hay dos stacks:

| Stack | Qué contiene | Quién lo aplica |
| --- | --- | --- |
| [infra/bootstrap/](infra/bootstrap/) | El bucket del state (`recall-<cuenta>-tfstate`, versionado y cifrado) y los tres roles que GitHub Actions asume por OIDC | Una persona, **una sola vez**, desde su máquina (ver [Bootstrap](#bootstrap-una-sola-vez)) |
| [infra/production/](infra/production/) | Toda la producción (tabla de abajo) | GitHub Actions: plan en cada PR y apply al integrar en `main` |

El *identity provider* OIDC de GitHub (`token.actions.githubusercontent.com`) **no lo crea ni lo borra** ningún stack: es de toda la cuenta y lo usan otros proyectos. El bootstrap solo lo lee.

### Piezas

| Pieza | Recurso | Configuración | Archivo |
| --- | --- | --- | --- |
| Red | VPC por defecto y tres security groups: `recall-alb-sg`, `recall-api-sg` y `recall-db-sg` | ALB: puerto 80 solo desde la *prefix list* de CloudFront (`com.amazonaws.global.cloudfront.origin-facing`). Tareas: 3000 solo desde el ALB. RDS: 5432 solo desde las tareas | [network.tf](infra/production/network.tf) |
| Base de datos | RDS `recall-prod` | PostgreSQL 17, `db.t4g.micro`, 20 GB `gp3` cifrados, Single-AZ, **sin IP pública**, respaldos de 1 día y protección contra borrado. El usuario maestro `recall_admin` tiene la contraseña en Secrets Manager (la administra RDS); el API usa `recall_app`, dueño de la base `recall`, sin superusuario ni permiso para crear bases o roles. TLS con `sslmode=verify-full` (la imagen trae el CA de RDS en `NODE_EXTRA_CA_CERTS`) | [database.tf](infra/production/database.tf), [bootstrap-db.ts](prisma/bootstrap-db.ts) |
| Imágenes | ECR `recall-api` | `recall-api:<sha>` (el API, etapa `runtime` del [Dockerfile](Dockerfile)) y `recall-api:tools-<sha>` (bootstrap de la base, migraciones y seed, etapa `tools`). Se quedan las 20 más recientes | [ecs.tf](infra/production/ecs.tf) |
| Cómputo | ECS: cluster `recall` y servicio `recall-api` | Fargate **ARM64** (Graviton), 0.25 vCPU y 512 MB, 1 tarea, *circuit breaker* con rollback e IP pública para llegar a ECR y SSM sin NAT. La task `recall-tools` prepara la base y corre las migraciones y el seed | [ecs.tf](infra/production/ecs.tf) |
| Balanceador | ALB `recall-alb` y target group `recall-api-tg` | Listener HTTP:80; destinos por IP en el puerto 3000; health check `/health/ready` cada 15 s; 30 s para drenar conexiones al reemplazar una tarea | [alb.tf](infra/production/alb.tf) |
| HTTPS | CloudFront | Certificado de `*.cloudfront.net`, HTTP → HTTPS (301), **sin caché** (`Managed-CachingDisabled`), reenvía encabezados, cookies y query (`Managed-AllViewer`), WebSockets y 60 s de espera al origen | [cdn.tf](infra/production/cdn.tf) |
| Archivos | S3 `recall-audio-prod` | Privado (*Block Public Access*), cifrado AES256 y CORS solo desde la URL pública y `extra_cors_origins` | [storage.tf](infra/production/storage.tf) |
| Secretos | SSM Parameter Store `/recall/prod/*` | Generados por Terraform: `JWT_SECRET`, `SEED_PASSWORD`, `APP_DB_PASSWORD` y `DATABASE_URL`. Desde los secrets del environment `production`: `SMTP_*`, `MAIL_FROM` y `GOOGLE_*`, como parámetros de **solo escritura** (`value_wo`): no quedan en el state | [secrets.tf](infra/production/secrets.tf) |
| Permisos | IAM: `recall-ecs-execution` y `recall-api-task` | Ejecución: bajar imágenes, escribir logs, leer solo `/recall/prod/*` y el secreto maestro de RDS (solo lo pide la task de tools). Tarea: el bucket, Transcribe y Bedrock | [iam.tf](infra/production/iam.tf) |
| Logs | CloudWatch: `/ecs/recall-api` y `/ecs/recall-tools` | JSON de pino, 30 días | [ecs.tf](infra/production/ecs.tf) |

Los roles de GitHub están en [infra/bootstrap/main.tf](infra/bootstrap/main.tf). Los tres se asumen por OIDC, sin llaves:

| Rol | Quién lo asume | Qué puede hacer |
| --- | --- | --- |
| `recall-terraform-plan` | Los pull requests de este repositorio (`…:pull_request`) | Leer (`ReadOnlyAccess`) y el archivo de bloqueo del state. Nada más |
| `recall-terraform-apply` | El environment `production` (`…:environment:production`), que solo acepta `main` | Crear, cambiar y destruir los recursos de producción, limitado a los nombres `recall-*`. En IAM solo toca `recall-ecs-execution` y `recall-api-task`: no puede cambiarse a sí mismo ni a los otros roles |
| `recall-github-deploy` | El environment `production` | Subir imágenes a `recall-api`, registrar task definitions, actualizar el servicio `recall-api`, correr `recall-tools` y pasar los dos roles de la app a ECS |

### Cómo despliega el pipeline

Al integrar en `main` (o con *Actions* → *CI* → *Run workflow*), después de que pasan lint, build, pruebas y la colección de Postman:

1. **`infra`** (Terraform): `fmt`, `validate`, `plan` y `apply` de `infra/production`. Si la infraestructura no existe, la crea completa (unos 15 minutos por RDS y CloudFront); si existe, solo aplica lo que cambió en `infra/` (sin cambios, no toca nada). Deja la URL en el resumen de la corrida.
2. **`deploy`**: construye las dos imágenes en un runner ARM64 y las sube a ECR. Toma la última revisión de cada task definition (la configuración la puso Terraform), le cambia la imagen por la del commit y registra la nueva. Corre la task `recall-tools` (`npm run db:release`: crea o actualiza `recall_app` y su base y aplica las migraciones), despliega el servicio con 1 tarea y comprueba que `/health/live` de la URL pública devuelva el SHA nuevo.

**Reparto entre Terraform y el pipeline.** Terraform es dueño de la infraestructura y de la *configuración* de las task definitions (variables, secretos, roles, logs). El job `deploy` es dueño de las *versiones*: la imagen y la revisión que corre el servicio. Por eso el servicio ignora `task_definition` y `desired_count` en Terraform. Terraform lo crea con 0 tareas (en la primera creación aún no hay imagen) y `deploy` lo deja en 1.

**Cambiar un secret de GitHub** (SMTP o Google): actualízalo en *Settings* → *Environments* → `production`, sube la variable del repositorio `TF_SECRETS_VERSION` (por ejemplo de `1` a `2`) y vuelve a correr *CI*. Terraform no guarda esos valores, así que no puede saber que cambiaron: la versión es lo que hace que los vuelva a escribir en SSM.

### Bootstrap (una sola vez)

Con credenciales de administrador de la cuenta, en local:

```bash
cd infra/bootstrap
mv backend.tf backend.tf.off            # el bucket del state aún no existe: el primer apply usa state local
terraform init && terraform apply
mv backend.tf.off backend.tf
terraform init -migrate-state           # sube el state del bootstrap al bucket que acaba de crear
rm -f terraform.tfstate terraform.tfstate.backup
terraform output                        # los valores para GitHub
```

Si la cuenta es otra, cambia el bucket en [infra/bootstrap/backend.tf](infra/bootstrap/backend.tf) y `github_sub_prefix` en [variables.tf](infra/bootstrap/variables.tf). Ese valor sale de `gh api repos/<owner>/<repo>/actions/oidc/customization/sub`.

En GitHub (*Settings* → *Secrets and variables* → *Actions*):

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Variable del repositorio | `TF_STATE_BUCKET` | Output `state_bucket` |
| Variable del repositorio | `AWS_TF_PLAN_ROLE_ARN` | Output `terraform_plan_role_arn` |
| Variable del repositorio | `AWS_TF_APPLY_ROLE_ARN` | Output `terraform_apply_role_arn` |
| Variable del repositorio (opcional) | `TF_SECRETS_VERSION` | `1` |
| Secret del repositorio | `AWS_DEPLOY_ROLE_ARN` | Output `github_deploy_role_arn` |
| Secrets del environment `production` | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Ver la tabla de [Desarrollo y producción](#desarrollo-y-producción) |

Después de cada creación de la infraestructura, agrega el output `google_callback_url` (está en el resumen del job `infra`) como URI de redireccionamiento autorizado del cliente OAuth en Google Cloud Console. Sin eso, el login con Google falla con `redirect_uri_mismatch`.

### Despliegue continuo, migraciones y seed

- **Al integrar en `main`** corren `infra` y `deploy` (arriba). Para volver a desplegar `main` sin cambios: *Actions* → *CI* → *Run workflow*.
- **La base** no se prepara a mano: la task de tools corre [prisma/bootstrap-db.ts](prisma/bootstrap-db.ts) antes de cada migración. Con el usuario maestro crea `recall_app` y la base `recall`, o si ya existen solo deja la contraseña de `recall_app` igual a la de SSM. Se puede correr cuantas veces sea.
- **El seed** no corre solo porque **borra todos los datos**. Se lanza a mano con la misma task de tools; la red es la del servicio:

  ```bash
  NETWORK=$(aws ecs describe-services --cluster recall --services recall-api --query 'services[0].networkConfiguration' --output json)
  aws ecs run-task --cluster recall --launch-type FARGATE --task-definition recall-tools \
    --network-configuration "$NETWORK" \
    --overrides '{"containerOverrides":[{"name":"tools","command":["npm","run","seed"]}]}'
  aws logs tail /ecs/recall-tools --since 10m
  ```

- **Volver a una versión anterior:** el *circuit breaker* lo hace solo si la versión nueva no pasa el health check. A mano: `aws ecs update-service --cluster recall --service recall-api --task-definition recall-api:<revisión>`.

### Antes de subir un cambio

Los mismos pasos del CI, en local:

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
docker build --target runtime -t recall-api:local .   # la imagen que se despliega (Fargate usa --platform linux/arm64)
terraform fmt -recursive infra                         # si cambiaste la infraestructura
terraform -chdir=infra/production init -backend=false && terraform -chdir=infra/production validate
```

### Logs y monitoreo

```bash
aws logs tail /ecs/recall-api --follow                              # el log del API (JSON, una línea por petición)
aws logs tail /ecs/recall-api --since 1h --filter-pattern '"<requestId>"' # todo lo de una petición (X-Request-Id)
aws ecs describe-services --cluster recall --services recall-api \
  --query 'services[0].{revision:taskDefinition,running:runningCount,deployments:deployments[].rolloutState}'
```

El estado del health check está en la consola: *EC2* → *Target groups* → `recall-api-tg` → *Targets*.

### Equivalencias con Render

| En Render | En este despliegue |
| --- | --- |
| **Deploy Hook** (URL secreta que dispara un despliegue) | **OIDC**: GitHub Actions pide credenciales temporales al rol `recall-github-deploy`, que solo acepta el environment `production` de este repositorio. No hay ninguna URL ni llave que se pueda filtrar |
| **Auto-Deploy** | ECS no mira el repositorio (equivale a *Auto-Deploy* desactivado): solo despliega el job `deploy`, después de que pasen los checks en `main` |
| **Health Check Path** | Health check del target group: `/health/ready`. El ALB solo manda tráfico a tareas sanas y ECS reemplaza las que fallan |
| Pestaña **Logs** | CloudWatch Logs (`/ecs/recall-api`), con `aws logs tail` o en la consola |
| **Environment** y *Secret Files* | `environment` de la task definition (valores no secretos) y SSM Parameter Store (secretos), los dos definidos en Terraform |
| *Blueprint* (`render.yaml`) | Terraform en [infra/](infra/): toda la infraestructura como código, con plan en cada PR y apply al integrar |
| *Rollback* | Automático con el *circuit breaker*, o a mano con una revisión anterior de la task definition |
| Tipo de instancia | Fargate: 0.25 vCPU y 512 MB en ARM64 |
| PostgreSQL de Render | RDS PostgreSQL 17 privada, con un usuario de permisos mínimos |

### Costo, apagar y volver a encender

Encendido cuesta alrededor de **US$1.5 al día** (Fargate, RDS, ALB e IPs públicas). El bootstrap (bucket del state y roles) cuesta centavos al mes y se queda siempre.

- **Apagar** (deja de cobrar todo): *Actions* → **Terraform destroy** → *Run workflow* sobre `main`, escribiendo `recall` para confirmar. Le quita la protección contra borrado a RDS, destruye todo `infra/production` (la base y los archivos **se pierden, sin snapshot**), da de baja las revisiones de las task definitions y deja en el resumen lo que quedó. No toca el bootstrap ni el *identity provider* OIDC.
- **Volver a encender:** *Actions* → *CI* → *Run workflow* sobre `main`, o el siguiente merge. Terraform crea todo desde cero y `deploy` prepara la base vacía, migra y despliega. La URL de CloudFront es otra: actualiza el callback de Google y corre el seed si hacen falta datos de prueba.
- **Integrar en `main` enciende producción** si estaba apagada. Si no la necesitas, vuelve a correr **Terraform destroy** después.

## CI/CD (GitHub Actions)

Los workflows están en [.github/workflows/](.github/workflows/). `ci.yml` corre en cada `git push` (cualquier rama) y en los Pull Requests hacia `develop` y `main`; al integrar en `main` además **aplica la infraestructura con Terraform y despliega a producción**.

| Workflow | Qué hace |
| --- | --- |
| `ci.yml` | **Lint** (ESLint), **typecheck + build** (`prisma validate`, `tsc`), **pruebas con cobertura**, un job con PostgreSQL de servicio que aplica las migraciones, corre el seed dos veces (para comprobar que es repetible), arranca el API, corre la colección de Postman con newman y revisa que las vistas muestren datos, y en `main` la **infraestructura con Terraform** y el **despliegue a AWS** |
| `terraform-plan.yml` | En los Pull Requests que tocan `infra/`: `terraform fmt -check`, `validate` de los dos stacks y el `plan` de producción contra el state real, con el rol de solo lectura. El plan queda en el resumen del job |
| `terraform-destroy.yml` | Manual (*Run workflow*, confirmando con `recall`): destruye toda la producción para que no cobre. Ver [Costo, apagar y volver a encender](#costo-apagar-y-volver-a-encender) |
| `sonarqube.yml` | Análisis de SonarQube Cloud con el reporte de ESLint y la cobertura de las pruebas (`coverage/lcov.info`, con un PostgreSQL de servicio) y **Quality Gate**: si no pasa, el workflow falla. Corre en los Pull Requests y en push a `main` |
| `docker.yml` | En cada Pull Request comprueba que el [Dockerfile](Dockerfile) construye. No publica: el único registro de imágenes es Amazon ECR, y lo llena el job `deploy` |

Jobs de `ci.yml`:

| Job (id) | Nombre del check | Qué revisa |
| --- | --- | --- |
| `lint` | Lint (ESLint) | `npm run lint` |
| `build` | Typecheck y build | `prisma validate`, `tsc` y `npm run build`. Además corre `npm audit --audit-level=high` de forma **informativa** (`continue-on-error`): hoy reporta avisos que vienen de dependencias de terceros (`effect` por la CLI de Prisma, `cross-spawn` por `swagger-jsdoc` y `ws` por Socket.IO) y `npm audit fix` sin `--force` no los resuelve, así que el reporte queda en el log sin bloquear |
| `test` | **Pruebas y cobertura** | Con un PostgreSQL de servicio (base `recall_test`): `npm ci` con la caché de `setup-node`, `npm run db:deploy` y `npm run test:coverage` (ver [Pruebas](#pruebas)). Deja la tabla de cobertura en el resumen del workflow y sube la carpeta `coverage/` como artifact `coverage` (14 días). Es el check que exige la protección de `main` y del que depende el despliegue |
| `database` | Migraciones, seed y colección de Postman | Migraciones, seed dos veces, arranque del API, newman, vistas, `X-Request-Id`, Swagger (redocly) y que el log no tenga contraseñas ni tokens |
| `infra` | Infraestructura (Terraform) | Solo en push a `main` (o a mano con *Run workflow*) y después de que pasen los cuatro anteriores. Pide credenciales temporales por **OIDC** al rol `recall-terraform-apply`, corre `fmt`, `validate`, `plan` y `apply` de `infra/production` (crea todo si no existe) y pasa la URL, el cluster y el servicio al job siguiente |
| `deploy` | Despliegue a producción (ECS) | Después de `infra`. Credenciales por **OIDC** del rol `recall-github-deploy` (sin llaves de AWS en GitHub). Construye en un runner ARM64 la imagen del API (`recall-api:<sha>`) y la de tools (`recall-api:tools-<sha>`) y las sube a ECR. Registra revisiones nuevas de las task definitions que dejó Terraform, con la imagen del commit, y corre la tarea de tools: **bootstrap de la base y migraciones** (si fallan, se detiene y sigue la versión anterior). Despliega el servicio con 1 tarea esperando a que quede estable (con *circuit breaker* y rollback) y comprueba que `/health/live` de la URL pública devuelva el SHA nuevo |

Ningún secreto vive en el YAML: el `JWT_SECRET` de `ci.yml` es solo para el CI (no lo usa ningún entorno real) y las pruebas usan su propio secreto de prueba; las contraseñas de PostgreSQL son las de la base desechable del servicio.

**Despliegue.** Los jobs `infra` y `deploy` y el workflow Destroy usan el environment `production` de GitHub, que solo acepta la rama `main` y guarda los secrets de SMTP y Google. Los roles de apply y de despliegue solo los puede asumir ese environment de este repositorio; sus permisos están en [infra/bootstrap/main.tf](infra/bootstrap/main.tf) (ver [Despliegue en AWS](#despliegue-en-aws)). La URL pública ya no es una variable: sale de los outputs de Terraform. En `main` una corrida nueva no cancela a la que está aplicando o desplegando: se forma en la cola (el state de Terraform además se bloquea con `use_lockfile`).

Para que SonarQube funcione hay que configurarlo una vez:

1. Entrar a <https://sonarcloud.io> con GitHub e importar el repositorio (organización `sebastian0023`).
2. En el proyecto, **Administration → Analysis Method**: desactivar *Automatic Analysis* (se usa el de GitHub Actions).
3. Generar un token (**My Account → Security**) y guardarlo en GitHub como secreto del repositorio `SONAR_TOKEN` (**Settings → Secrets and variables → Actions**).
4. Si la organización o la llave del proyecto son distintas, actualizarlas en [sonar-project.properties](sonar-project.properties).

## Estructura

```
recall-api/
├── .github/workflows/        # CI/CD: ci, sonarqube, docker, terraform-plan, terraform-destroy
├── infra/
│   ├── bootstrap/            # Terraform: bucket del state y roles OIDC de GitHub (se aplica una vez)
│   └── production/           # Terraform: toda la producción (la aplica el job infra)
├── docs/
│   ├── api.postman_collection.json
│   ├── postman-files/        # archivos de prueba de la carpeta Archivos (newman --working-dir)
│   ├── aws/                  # desarrollo: política IAM mínima y CORS del bucket recall-audio-dev
│   ├── documentacion.md      # fuente editable del documento (Markdown PDF)
│   └── img/                  # logo, diagramas y evidencias del documento
├── prisma/
│   ├── schema.prisma         # esquema de la base de datos
│   ├── migrations/           # migraciones versionadas
│   ├── seed.ts               # datos de prueba (npm run seed)
│   └── bootstrap-db.ts       # usuario recall_app y base recall en RDS (npm run db:bootstrap)
├── scripts/                  # socket-demo.ts (npm run socket:demo)
├── tests/                    # pruebas con Vitest + Supertest (setup/, helpers/ y *.test.ts)
├── vitest.config.ts
├── seed/assets/              # avatares y audio de ejemplo que sube el seed
├── public/                   # CSS de las vistas y js/recording-live.js (Socket.IO en el detalle)
├── views/                    # plantillas Handlebars (layouts/, recordings/, users/, login, register)
├── src/
│   ├── index.ts              # conecta a la BD y arranca el servidor HTTP con Socket.IO en el mismo puerto
│   ├── app.ts                # Express, cors, json, rutas, notFound, errorHandler
│   ├── config/               # env.ts (variables de entorno) y files.ts (tipos y máximos de los archivos)
│   ├── docs/                 # swagger.ts (configuración OpenAPI y /docs) y schemas.ts (esquemas, parámetros y respuestas compartidos)
│   ├── lib/                  # prisma, password (bcrypt), token (JWT), oneTimeToken, appLink, permissions, ApiError, logger (pino)
│   ├── middlewares/          # auth, validate, upload (multer + file-type), errorHandler, notFound, requestLogger
│   ├── schemas/              # esquemas zod de body, params y query por módulo
│   ├── models/               # tipos TypeScript por entidad
│   ├── controllers/          # lógica de cada endpoint (consultas con Prisma) + vistas
│   ├── services/             # mail, storage (S3 o disco local), clientes de Transcribe y Bedrock
│   ├── realtime/             # io.ts (Socket.IO autenticado), events.ts, notifications.ts y rooms.ts (recording:join)
│   └── routes/               # un Router por módulo + index.ts + view.routes.ts
├── docker-compose.yml
├── Dockerfile
├── eslint.config.js
├── sonar-project.properties
├── documentacion.pdf         # documento del proyecto (versión 6, final)
├── prisma.config.ts
├── .env.example
└── package.json
```

## Modelo de datos y relaciones

- `User` 1 — N `Recording`
- `Recording` 1 — 1 `Transcription` (`recordingId` único)
- `Recording` 1 — N `Summary`
- `User` 1 — N `AuthToken`: tokens de un solo uso (`VERIFY_EMAIL` o `RESET_PASSWORD`) con `expiresAt` y `usedAt`. En la BD solo se guarda el `sha256` del token (`tokenHash`); el token en claro solo viaja en el enlace del correo y `tokenHash` nunca aparece en una respuesta.
- `User.emailVerified` indica si el usuario confirmó su correo (`false` al registrarse; los usuarios que ya existían al crear la columna quedaron en `true`).
- `User` 1 — N `FileAsset` (`ownerId`): metadatos de cada archivo subido (`key` única en el almacenamiento, `kind` `RECORDING_AUDIO` o `AVATAR`, `originalName`, `mimeType` detectado por contenido, `sizeBytes`). El archivo nunca se guarda en la BD; la `key` no aparece en las respuestas (`toPublicFile` regresa `{ id, originalName, mimeType, sizeBytes, url, createdAt }`).
- `Recording` 1 — 1 `FileAsset` (`audioFileId`, opcional) y `User` 1 — 1 `FileAsset` (`avatarFileId`, opcional). `Recording.s3Key` también es opcional: una grabación se puede crear sin audio y recibirlo después.
- Índices únicos: `User.email`, `User.avatarFileId`, `Recording.audioFileId`, `FileAsset.key`, `Transcription.recordingId`, `AuthToken.tokenHash`.
- `User.passwordHash` guarda el hash bcrypt (nulo para usuarios que entren solo con un proveedor externo). Prisma lo omite de todas las consultas y nunca aparece en una respuesta.

Relaciones visibles en las respuestas:

- `GET /users/:id` incluye las `recordings` del usuario.
- `GET /recordings` incluye el `user` de cada grabación.
- `GET /recordings/:id` incluye `user`, `transcription` y `summaries`.
- Rutas anidadas: `GET /recordings/:id/summaries` y `GET /recordings/:id/transcription`.

## Política de borrado

Borrado **físico**, resuelto en el código (no con triggers; las llaves foráneas son `RESTRICT`, salvo la de `AuthToken`):

| Se elimina | Qué pasa |
| --- | --- |
| `Recording` | Se borran sus `Summary`, su `Transcription`, la grabación y su `FileAsset` de audio, dentro de una transacción. Después se borran el audio y el JSON de Transcribe del almacenamiento. Responde 204. |
| `User` | Si tiene grabaciones, **no se elimina**: responde 409. Si no, se borran sus `FileAsset` (el avatar) y el usuario en una transacción, y luego los archivos del almacenamiento. |
| `FileAsset` | Lo borra el código junto con su grabación o su usuario. El archivo **no** se guarda en la BD, solo sus metadatos (`key`, tipo, nombre original, MIME detectado y tamaño). |
| `AuthToken` | Se borran junto con su usuario (`ON DELETE CASCADE`). Es la única excepción a `RESTRICT`: son datos internos de seguridad que el API no expone. |
| `Transcription` / `Summary` | Se elimina directamente (no tienen dependientes). Responde 204. |

## Endpoints

Prefijo `/api/v1` (excepto los health checks).

| Módulo | Método y ruta | Respuesta |
| --- | --- | --- |
| Health | `GET /health` | 200 `{ status: "ok" }`. No consulta la base; la usa el CI |
| Health | `GET /health/live` | 200 `{ status: "ok", version }`: el proceso está vivo. No consulta la base; `version` sale de `APP_VERSION` |
| Health | `GET /health/ready` | 200 `{ status: "ok" }` si la base responde a `SELECT 1` en menos de 2 s; si no, 503 `{ status: "unavailable" }` (el detalle va al log). Es el health check del balanceador |
| Auth | `POST /auth/register` | 201 usuario creado (rol `USER`); 409 si el correo ya existe; 400 si falta un campo, la contraseña mide menos de 8 o se envía `role` |
| Auth | `POST /auth/login` | 200 `{ accessToken, tokenType, expiresIn, user }`; 401 `Incorrect email or password` (mismo mensaje si el correo no existe o la contraseña es incorrecta) |
| Auth | `GET /auth/me` | 200 usuario autenticado, con `emailVerified` (401 sin sesión) |
| Auth | `POST /auth/forgot-password` | 200 siempre con el mismo mensaje, exista o no el correo; 400 si el correo no tiene formato válido |
| Auth | `POST /auth/reset-password` | 200 contraseña actualizada; 400 si el token es inválido, expiró o ya se usó, o la contraseña no cumple las reglas |
| Auth | `POST /auth/verify-email` | 200 usuario con `emailVerified: true`; 400 si el token es inválido, expiró o ya se usó |
| Auth | `POST /auth/resend-verification` | 200 correo reenviado (o ya verificado, sin enviar nada); 401 sin sesión |
| Users | `GET /users` | 200 lista (solo `ADMIN`) |
| Users | `GET /users/:id` | 200 usuario con sus grabaciones; 404; 400 |
| Users | `PATCH /users/:id` | 200; 404; 409 si el correo ya existe |
| Users | `DELETE /users/:id` | 204; 404; 409 si tiene grabaciones |
| Users | `GET /users/:id/avatar` | 302 a la imagen (pública, sin sesión); 404 si no tiene |
| Users | `DELETE /users/:id/avatar` | 204; 403; 404 si no tiene |
| Users | `PUT /users/:id/avatar` | 201 foto subida o reemplazada (multipart, campo `avatar`); 400 `FILE_REQUIRED`; 403; 404; 413 `FILE_TOO_LARGE`; 422 `INVALID_FILE_TYPE` |
| Recordings | `GET /recordings` | 200 lista |
| Recordings | `GET /recordings/:id` | 200 con `user`, `transcription` y `summaries`; 404; 400 |
| Recordings | `GET /recordings/:id/summaries` | 200 lista de resúmenes |
| Recordings | `GET /recordings/:id/transcription` | 200 transcripción; 404 si no tiene |
| Recordings | `POST /recordings` | 201; 403 `EMAIL_NOT_VERIFIED` si el correo no está verificado; 404 si el `userId` no existe |
| Recordings | `PATCH /recordings/:id` | 200; 404 |
| Recordings | `DELETE /recordings/:id` | 204 (borra dependientes); 404 |
| Recordings | `GET /recordings/:id/audio` | 302 a una URL firmada (`?download=true` para descargar); 401; 403; 404 si no tiene audio |
| Recordings | `DELETE /recordings/:id/audio` | 204; 403; 404 si no tiene audio; 409 en `PROCESSING` |
| Recordings | `PUT /recordings/:id/audio` | 201 audio subido o reemplazado (multipart, campo `audio`); 400 `FILE_REQUIRED`; 403; 404; 409 en `PROCESSING`; 413 `FILE_TOO_LARGE`; 422 `INVALID_FILE_TYPE` |
| Recordings | `POST /recordings/upload-url` | 201 `uploadUrl` y `s3Key`; 400 formato no soportado; 403 `EMAIL_NOT_VERIFIED`; 503 sin AWS |
| Recordings | `POST /recordings/:id/process` | 202 grabación `PROCESSING` (Amazon Transcribe); 400 `s3Key` ajena o formato; 409 ya en proceso, ya transcrita o audio no subido; 403 `EMAIL_NOT_VERIFIED`; 503 sin AWS |
| Recordings | `POST /recordings/:id/summarize` | 201 resumen generado con Claude en Bedrock (manda el correo); 409 sin transcripción; 422; 502/503 si Bedrock falla |
| Transcriptions | `GET /transcriptions` | 200 lista |
| Transcriptions | `GET /transcriptions/:id` | 200; 404; 400 |
| Transcriptions | `POST /transcriptions` | 201; 404 si no existe la grabación; 409 si ya tiene transcripción |
| Transcriptions | `PATCH /transcriptions/:id` | 200; 404 |
| Transcriptions | `DELETE /transcriptions/:id` | 204; 404 |
| Summaries | `GET /summaries` | 200 lista |
| Summaries | `GET /summaries/:id` | 200; 404; 400 |
| Summaries | `POST /summaries` | 201 y manda el correo "Tu resumen está listo" al dueño de la grabación; 404 si no existe la grabación |
| Summaries | `PATCH /summaries/:id` | 200; 404 |
| Summaries | `DELETE /summaries/:id` | 204; 404 |

Cualquier otra ruta responde 404 en JSON.

Filtros opcionales en los listados (validados): `GET /recordings?status=DONE&userId=<uuid>`, `GET /summaries?recordingId=<uuid>&template=CLASS`, `GET /transcriptions?recordingId=<uuid>`.

Formato de respuesta:

```json
{ "data": { "id": "…", "title": "Clase de Bases de Datos", "status": "UPLOADED" }, "message": "Recording created" }
```

## Validaciones y errores

**Validación.** El middleware reutilizable `validate({ body, params, query })` ([src/middlewares/validate.ts](src/middlewares/validate.ts)) corre antes del controlador, con esquemas zod por módulo en [src/schemas/](src/schemas/). Revisa campos obligatorios, tipos, longitudes, formatos (correo, UUID), rangos y enums. Los bodies son estrictos: un campo desconocido es un error, y el resultado validado reemplaza a `req.body`. Si algo falla responde 400 con el detalle de cada campo:

```json
{
  "error": {
    "message": "Invalid data",
    "details": [
      { "field": "email", "message": "Must be a valid email" },
      { "field": "durationSec", "message": "Must be 0 or more" }
    ],
    "requestId": "3b9ca8e6-9c30-46e5-a12c-a4ebddb0e9d3"
  }
}
```

**Errores.** Todos pasan por el middleware central [src/middlewares/errorHandler.ts](src/middlewares/errorHandler.ts) y responden `{ "error": { "message": "…", "requestId": "…" } }` (con `details` solo en validación y con `code` solo en algunos errores, p. ej. `EMAIL_NOT_VERIFIED`). `requestId` es el mismo del encabezado `X-Request-Id` y del log de esa petición. Nunca incluyen stack trace ni códigos de la BD: ese detalle solo se escribe en el log (ver [Logs](#logs)).

| Situación | Status |
| --- | --- |
| Body/params/query inválidos, JSON mal formado, valor demasiado largo para la BD | 400 |
| Falta el token, o es inválido, alterado o expiró | 401 |
| Correo sin verificar en una acción que lo exige | 403 `EMAIL_NOT_VERIFIED` |
| Recurso inexistente (`P2025`), ruta inexistente | 404 |
| Duplicado (`P2002`), usuario con grabaciones, referencia inválida (`P2003`) | 409 |
| Body demasiado grande | 413 |
| Cualquier otro error | 500 `Internal server error` |

## Problemas conocidos

| Problema | Por qué pasa | Qué hacer |
| --- | --- | --- |
| `npm run seed` borra todo | El seed vacía las tablas antes de cargar los datos de prueba, y borra del almacenamiento los archivos de los `FileAsset` anteriores | Úsalo solo en desarrollo o para preparar la demo; nunca sobre datos reales |
| CloudFront corta las peticiones largas a los 60 s | Es el tiempo máximo de espera de la distribución hacia el ALB | Las rutas lentas no esperan: `process` responde 202 y la transcripción sigue en segundo plano. `summarize` espera a Bedrock hasta `BEDROCK_TIMEOUT_MS` (60 s por defecto); con un resumen muy largo puede tocar ese límite y responder 504 |
| Una sola tarea en ECS | Socket.IO no tiene adaptador para varias instancias (un evento solo llegaría a los sockets de una tarea) y el sondeo de transcripciones se duplicaría | El servicio corre con 1 tarea. Para escalar habría que agregar el adaptador de Redis de Socket.IO y mover el sondeo a una cola |
| La transcripción tarda en aparecer | Transcribe no avisa al terminar: el API consulta el trabajo cada 15 segundos | La vista y `npm run socket:demo` reciben `recording:status` en cuanto el sondeo ve el cambio |
| Con `STORAGE_DRIVER=local` el reproductor no salta a un minuto | La ruta `/storage/local` manda el archivo completo y no atiende peticiones por rangos | Solo pasa en desarrollo; con S3, las URLs firmadas sí aceptan rangos |
| Sin llaves de AWS, procesar, resumir y subir con URL directa responden 503 | La integración con AWS está apagada o el driver es `local` | Es lo esperado en desarrollo y en el CI; en producción el *task role* de ECS da los permisos |
| `npm audit` reporta avisos | Vienen de dependencias de terceros (`effect` por Prisma, `cross-spawn` por `swagger-jsdoc`, `ws` por Socket.IO) y `npm audit fix` no los resuelve sin `--force` | El CI corre la auditoría como paso informativo, sin bloquear |
| El check de SonarQube puede salir en rojo | Depende del token de SonarCloud (`SONAR_TOKEN`); si vence, el análisis no se puede autenticar | Generar un token nuevo en SonarCloud y actualizar el secreto del repositorio |

## Integrantes

- **Daniel Sebastián Macías Macías:** conexión, modelos, CRUD, validaciones, manejo de errores y autenticación
- **Emilio Daniel Guzmán Seda:** seed, vistas con Handlebars (incluido el registro), roles y permisos, colección de Postman y casos de seguridad, CI/CD y documento

En la entrega final: **Daniel Sebastián** preparó el API para producción y armó la infraestructura en AWS (RDS, ECS, ALB, CloudFront, S3 y SSM), el despliegue continuo con OIDC, la protección de `main` y la documentación de producción; **Emilio** hizo las pruebas automatizadas (Vitest y Supertest), la colección de Postman contra producción, el recorrido del pipeline, el documento final y la presentación.
