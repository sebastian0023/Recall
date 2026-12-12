<style>
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 11pt; line-height: 1.45; }
  h1, h2, h3, h4 { color: #0F4761; font-weight: normal; }
  h4 { font-size: 11.5pt; margin: 1em 0 0.3em; }
  h1 { font-size: 20pt; } h2 { font-size: 15pt; margin-top: 1.4em; } h3 { font-size: 12.5pt; }
  h2, h3, h4 { break-after: avoid; page-break-after: avoid; }
  table { border-collapse: collapse; width: 100%; font-size: 9.5pt; margin: 0.4em 0 1em; }
  th { background: #DCE6F0; text-align: left; }
  th, td { border: 1px solid #BFBFBF; padding: 4px 6px; vertical-align: top; }
  tr, img, pre { break-inside: avoid; page-break-inside: avoid; }
  pre, code { white-space: pre-wrap; overflow-wrap: anywhere; }
  img { max-width: 100%; display: block; margin: 8px auto 2px; }
  img.evidence { border: 1px solid #D9D9D9; }
  .pair { display: flex; gap: 10px; break-inside: avoid; page-break-inside: avoid; }
  .pair img { width: 50%; min-width: 0; margin: 4px 0; }
  .cover { text-align: center; padding-top: 40px; }
  .cover p { margin: 4px 0; }
  .cover img { display: inline; }
  .caption { text-align: center; color: #595959; font-size: 9pt; margin-top: 2px; }
  .page-break { page-break-after: always; }
  .nota { background: #FFF4D6; border-left: 4px solid #C98A00; padding: 8px 10px; font-size: 10pt; }
</style>

<div class="cover">
  <p style="font-size: 14pt">INSTITUTO TECNOLÓGICO Y DE ESTUDIOS SUPERIORES DE OCCIDENTE</p>
  <br>
  <p style="font-size: 14pt">Tecnologías de desarrollo en el servidor</p>
  <br>
  <img src="img/iteso-logo.png" alt="ITESO" width="150">
  <br><br><br><br>
  <p style="font-size: 14pt">Entrega final: producción en AWS, CI/CD y pruebas (documento v6)</p>
  <br>
  <p>Presentan</p>
  <p>Emilio Daniel Guzmán Seda</p>
  <p>Daniel Sebastián Macías Macías</p>
  <p>Profesor: Francisco Javier Sevilla Medina</p>
  <br>
  <p>Fecha: domingo 6 de diciembre de 2026</p>
</div>

<div class="page-break"></div>

# Proyecto Integrador — Recall

**Documento del proyecto · versión 6 (final)** · Entrega final: producción en AWS, CI/CD y pruebas · 6 de diciembre de 2026

Recall es el REST API de una plataforma web que recibe audio de reuniones, clases y entrevistas, lo transcribe y genera resúmenes con IA, sin depender de un dispositivo dedicado. El MVP se mantiene lo más simple posible: un solo API en TypeScript con Express, PostgreSQL en Docker, autenticación propia con JWT, login opcional con Google, correos con nodemailer, logs con pino, documentación interactiva con Swagger, servicios de AWS (S3, Transcribe y Claude en Bedrock) y tiempo real con Socket.IO.

## Cambios respecto a la versión 5

| Tema | Versión 5 | Versión 6 (entrega final) |
| --- | --- | --- |
| Despliegue | Solo en local | En producción en AWS: CloudFront (HTTPS) → ALB → ECS Fargate, con RDS PostgreSQL privada, S3, secretos en SSM Parameter Store y logs en CloudWatch. URL pública: <https://dh70cid773wxv.cloudfront.net> |
| CI/CD | Lint, build, colección y SonarQube | Más el job **Pruebas y cobertura** y el job **Despliegue a producción (ECS)** con OIDC (sin llaves de AWS en GitHub). `main` protegida: solo entra por PR aprobado y con los checks en verde |
| Pruebas | Solo la colección de Postman | 170 pruebas automatizadas con Vitest y Supertest (unitarias, integración HTTP y Socket.IO), 66.7 % de líneas cubiertas |
| Health checks | `/health` | `/health/live` (versión desplegada) y `/health/ready` (base de datos, health check del balanceador) |
| Configuración | `.env` | En producción no hay `.env`: valores en la task definition, secretos en SSM; el API no arranca si falta una variable obligatoria |
| Seed | Contraseña `Recall2026!` | En producción usa su propia contraseña (`SEED_PASSWORD`) y no manda correos al dominio del seed |
| Colección de Postman | Solo local | Entornos local y de producción; en producción se saltan las peticiones que leen correos de Mailpit |

## Datos generales

| Campo | Valor |
| --- | --- |
| Nombre del proyecto | Recall |
| Tipo | REST API con TypeScript y Express, con vistas en Handlebars |
| Repositorio | github.com/sebastian0023/Recall (público) |
| URL de producción | <https://dh70cid773wxv.cloudfront.net> (vistas en `/login`, API en `/api/v1`, documentación en `/docs`) |
| Acceso del profesor | fsevilla@gmail.com como colaborador |
| Materia | Tecnologías de desarrollo en el servidor · ITESO |

### Integrantes

| Nombre | Responsabilidades |
| --- | --- |
| Daniel Sebastián Macías Macías | Conexión a la BD, modelos y migraciones, CRUD con Prisma, validaciones con zod, manejo de errores, autenticación con JWT y bcrypt, login con Google. En la entrega 3: logging con pino, Swagger, servicio de correo, tokens de un solo uso, verificación, recuperación de contraseña y el correo «Tu resumen está listo». En la entrega 4: primera integración de S3, Amazon Transcribe y Claude en Bedrock, planeación de los issues y revisión de los PR. En la entrega final (issues #52 a #58): preparación para producción, infraestructura en AWS (RDS, ECS, ALB, CloudFront, S3 y SSM), despliegue continuo con OIDC, protección de `main` y documentación de producción |
| Emilio Daniel Guzmán Seda | Seed, vistas con Handlebars (incluido el registro), roles y permisos, colección de Postman y casos de seguridad, CI/CD (ESLint, SonarQube, Docker) y documento. En la entrega 3: pruebas de los flujos de correo y de los logs, corrección de `/docs` en Windows, revisión de `.env.example` y documento v4. En la entrega 4 (issues #31 a #39): módulo del servicio de terceros, almacenamiento S3/local, modelo `FileAsset`, subida, descarga y borrado de archivos, Socket.IO con eventos y rooms, seed con archivos, colección, `socket:demo` y documento v5. En la entrega final (issues #59 a #66): pruebas automatizadas con Vitest y Supertest, job de pruebas y cobertura en el CI, entornos de Postman para producción, recorrido del pipeline, documento final y presentación |

Ambos integrantes trabajan en ramas por funcionalidad que llegan a `main` mediante Pull Request.

## Descripción

### Problema

En reuniones, clases y entrevistas se pierde información porque tomar notas y prestar atención al mismo tiempo es difícil. Las herramientas que lo resuelven suelen requerir hardware de pago, están pensadas para el inglés o cobran suscripciones en dólares.

### Solución propuesta

Recall permite subir un archivo de audio. El API lo guarda en Amazon S3, lo transcribe con Amazon Transcribe y genera un resumen con Claude Haiku 4.5 en Amazon Bedrock. El estado de la transcripción y los resúmenes nuevos llegan en vivo por Socket.IO. El usuario consulta y edita sus grabaciones, transcripciones y resúmenes desde el API o desde las vistas web.

### Alcance del MVP

- Registro e inicio de sesión con correo y contraseña, o con Google.
- Roles `USER` y `ADMIN`: cada usuario administra solo sus datos; el administrador ve todo.
- CRUD de grabaciones; el archivo de audio se guarda en S3 (privado) y cada usuario tiene una foto de perfil (pública).
- Transcripción en español con Amazon Transcribe.
- Resumen con Claude Haiku 4.5 en Amazon Bedrock usando una de tres plantillas fijas: reunión, clase o entrevista.
- Avisos en tiempo real del estado de la grabación y de los resúmenes nuevos.
- Consulta y edición de transcripciones y resúmenes, desde el API y desde vistas web.

### Esta entrega (producción, CI/CD y pruebas)

- **Producción en AWS:** el API corre en ECS Fargate detrás de un ALB y de CloudFront (HTTPS sin dominio propio), con RDS PostgreSQL privada, S3, secretos en SSM Parameter Store y logs en CloudWatch. El cliente son las vistas web que sirve el mismo API.
- **Despliegue continuo:** al integrar en `main`, el job `deploy` construye la imagen, aplica las migraciones con una tarea de ECS, actualiza el servicio y comprueba la versión en la URL pública. GitHub entra a AWS por OIDC, sin llaves guardadas.
- **Protección de `main`:** solo se integra por PR aprobado y con los checks en verde, entre ellos **Pruebas y cobertura**.
- **Pruebas automatizadas:** 170 pruebas con Vitest y Supertest; 66.7 % de líneas cubiertas.
- **Verificación contra producción:** la colección de Postman con un entorno de producción y el recorrido completo del pipeline documentado.

### Fuera del alcance

- Carpetas, etiquetas y plantillas personalizadas.
- Transcripción en vivo mientras se graba (aquí se transcribe el archivo ya subido), aplicación móvil y compartir grabaciones.
- Subida resumible o por partes de archivos grandes: el máximo de 25 MB cubre una reunión de más de 20 minutos en mp3.
- Colas para enviar correos en segundo plano y reintentos automáticos.
- Enviar los logs a un servicio externo o guardarlos en archivos: por ahora salen por la salida estándar.
- Varias instancias del API: corre una sola tarea, porque Socket.IO no comparte las rooms entre instancias sin un adaptador y el sondeo de Transcribe se duplicaría.
- Dominio propio: se usa el dominio de CloudFront (`*.cloudfront.net`).

## Proyectos similares y referencias

Recall toma como referencia principal a Plaud, pero elimina la dependencia de hardware y se enfoca en usuarios hispanohablantes.

| Referencia | Qué ofrece | Diferencia con Recall |
| --- | --- | --- |
| Plaud | Grabadoras físicas (Note, Note Pro, NotePin) de USD 159 a 189, con app que transcribe y resume con plantillas. Plan Pro de USD 17.99 al mes para 1,200 minutos. | Recall no requiere comprar un dispositivo: graba desde el navegador. |
| Otter.ai | Transcripción de reuniones y audios importados en 6 idiomas, con resúmenes y bot para Zoom, Teams y Meet. Plan gratuito limitado a 3 archivos importados. | Recall prioriza archivos subidos y grabación presencial, sin límite artificial de importaciones. |
| Fireflies.ai, tl;dv | Bots que se unen a videollamadas, transcriben y generan notas. | Enfocados en reuniones en línea; Recall cubre clases y entrevistas presenciales. |
| Grabadora de Google Pixel | Transcripción local en el teléfono. | Exclusiva de un modelo de teléfono y sin resúmenes por plantilla. |

### Motivo para desarrollar una herramienta similar

- **Sin hardware:** cualquier persona con navegador puede usarla, sin pagar un dispositivo de más de USD 150.
- **Español latino como prioridad:** plantillas y resúmenes pensados para contextos académicos y laborales en México.
- **Control de los datos:** el audio vive en un bucket propio, con políticas de retención definidas por el proyecto.
- **Fin académico:** integra autenticación, base de datos relacional, almacenamiento en la nube, contenedores y patrones de diseño.

## Stack de tecnologías

### Backend y base de datos

| Capa | Tecnología | Uso en el proyecto |
| --- | --- | --- |
| Lenguaje | TypeScript (strict) | Tipado estático |
| Runtime | Node.js 24 LTS | Ejecución del API |
| Framework HTTP | Express 5 | Rutas, middlewares, controladores y vistas |
| Base de datos | PostgreSQL 17 | Usuarios, grabaciones, transcripciones y resúmenes |
| ORM y migraciones | Prisma 7 | Esquema, migraciones versionadas y consultas tipadas |
| Validación | zod | Esquemas de body, params y query |
| Autenticación | bcryptjs y jsonwebtoken | Hash de contraseñas y sesión con JWT (HS256) |
| Login con proveedor | Google OAuth 2.0 / OpenID Connect | Login opcional con una cuenta de Google |
| Vistas | Handlebars (express-handlebars) | Registro, login, listados y detalle con datos de la BD |
| Correo | nodemailer + Mailpit (Docker) | Envío por SMTP; Mailpit recibe los correos en desarrollo y los muestra en <http://localhost:8025> |
| Logging | pino + pino-http | Una línea por petición con su id, niveles y redacción de secretos |
| Documentación | swagger-jsdoc + swagger-ui-express | Especificación OpenAPI 3 y Swagger UI en `/docs` |
| Contenedores | Docker Compose / Dockerfile | PostgreSQL local e imagen del API |
| Calidad y CI/CD | ESLint, SonarQube Cloud, GitHub Actions | Lint, quality gate, pruebas de la colección e imagen Docker en cada push |

### Librerías

| Librería | Para qué se usa | Entrega |
| --- | --- | --- |
| express, cors, dotenv | Servidor HTTP, orígenes permitidos y variables de entorno | Planeación |
| prisma, @prisma/client, @prisma/adapter-pg, pg | Esquema, migraciones y conexión a PostgreSQL | Planeación / Entrega 1 |
| zod | Validación de body, params y query | Entrega 1 |
| express-handlebars | Motor de vistas | Entrega 1 |
| bcryptjs | Hash de contraseñas (10 rondas) | Entrega 2 |
| jsonwebtoken | Firma y verificación de los JWT | Entrega 2 |
| cookie-parser | Leer la cookie de sesión de las vistas | Entrega 2 |
| nodemailer | Enviar los correos por SMTP | Entrega 3 (esta) |
| pino, pino-http, pino-pretty | Logger único, línea por petición y formato legible en desarrollo | Entrega 3 (esta) |
| swagger-jsdoc, swagger-ui-express | Generar la especificación OpenAPI desde comentarios `@openapi` y servirla en `/docs` | Entrega 3 (esta) |
| eslint, typescript-eslint | Linter de TypeScript (también corre en CI) | Entrega 1 |
| tsx, typescript | Ejecución en desarrollo, seed y compilación | Planeación |
| @aws-sdk/client-s3, @aws-sdk/s3-request-presigner | Guardar, leer y borrar archivos en S3 y firmar URLs que vencen | Entrega 4 (esta) |
| @aws-sdk/client-transcribe | Lanzar y consultar los trabajos de Amazon Transcribe | Entrega 4 (esta) |
| @anthropic-ai/bedrock-sdk | SDK oficial de Anthropic para llamar a Claude en Amazon Bedrock | Entrega 4 (esta) |
| multer, file-type | Recibir el archivo multipart en memoria y detectar su tipo real por los primeros bytes | Entrega 4 (esta) |
| socket.io, cookie | Servidor de tiempo real en el mismo puerto y lectura de la cookie de sesión en el handshake | Entrega 4 (esta) |
| socket.io-client | Cliente de consola de `npm run socket:demo` (solo desarrollo) | Entrega 4 (esta) |

El login con Google no usa una librería: el API habla directamente con los endpoints de autorización y de token de Google con `fetch`.

### Servicios externos

| Servicio | Uso |
| --- | --- |
| Google (OAuth 2.0 / OpenID Connect) | Login opcional con una cuenta de Google. Se activa con tres variables de entorno |
| Amazon S3 | Bucket privado `recall-audio-dev` (us-east-1, SSE-S3, Block Public Access) para el audio, las fotos de perfil y el JSON de Transcribe |
| Amazon Transcribe | Transcripción por lotes en español (`TRANSCRIBE_LANGUAGE`, por defecto es-US) con identificación de hasta 10 hablantes |
| Amazon Bedrock | Claude Haiku 4.5 (perfil de inferencia `us.anthropic.claude-haiku-4-5-20251001-v1:0`) genera el resumen a partir de la plantilla elegida |

### Alternativas investigadas

| Necesidad | Elegida | Alternativas |
| --- | --- | --- |
| Framework | Express | NestJS, Fastify |
| ORM | Prisma | TypeORM, Drizzle |
| Validación | zod | express-validator, joi |
| Vistas | Handlebars | EJS, Pug, cliente React separado |
| Autenticación | JWT propio con bcrypt | Amazon Cognito, Auth0, sesiones en servidor |
| Login con proveedor | Google con OAuth 2.0 directo | Passport.js, Cognito Hosted UI |
| Transcripción | Amazon Transcribe | OpenAI Whisper, Deepgram, AssemblyAI |
| Resúmenes | Claude Haiku 4.5 en Amazon Bedrock | OpenAI API, Ollama local, Claude por la API directa de Anthropic |
| Almacenamiento | Amazon S3 (y disco local en desarrollo) | Cloudflare R2, MinIO, guardar el archivo en la BD |
| Validación de archivos | file-type (por contenido) | Confiar en la extensión o en el `Content-Type` del cliente |
| Tiempo real | Socket.IO | WebSocket nativo (`ws`), Server-Sent Events, recargar la página cada cierto tiempo |
| Correo | nodemailer + Mailpit | Resend, SendGrid, Amazon SES, Ethereal, Mailtrap |
| Logging | pino | winston, log4js, morgan |

En la versión 2 se usaba Amazon Cognito. Se cambió a autenticación propia porque la entrega pide implementar el registro, el login y el manejo de tokens en el API, y porque Cognito dependía de una sola cuenta de AWS para probar cualquier cosa. Con JWT propio, cualquier integrante (y el profesor) puede correr y probar todo en local.

## Arquitectura

![Arquitectura del MVP](img/arquitectura.png)

<p class="caption">Arquitectura del MVP · un API en Express, PostgreSQL local y servicios externos</p>

El API corre en la máquina del desarrollador y se conecta a PostgreSQL en Docker. Sigue el patrón MVC:

- **Rutas** (`src/routes/`): definen los endpoints de cada módulo bajo `/api/v1` y las rutas de las vistas, y aplican los middlewares.
- **Middlewares** (`src/middlewares/`): `requestLogger` (línea por petición e id), `requireAuth` y `viewAuth` (verifican el JWT), `requireRole`, `requireSelfOrAdmin` y `requireVerifiedEmail` (permisos), `validate` (zod), `notFound` (404) y `errorHandler` (respuesta de error uniforme y log del error).
- **Servicios** (`src/services/`): correo y sus plantillas; almacenamiento (`storage.service`); archivos (`file.service`); clientes de Transcribe y Bedrock con su manejo de errores (`external.ts`); transcripción y resúmenes.
- **Tiempo real** (`src/realtime/`): `io.ts` monta Socket.IO y autentica cada conexión; `notifications.ts` emite los eventos; `rooms.ts` atiende `recording:join`.
- **Controladores** (`src/controllers/`): reciben la petición validada, revisan permisos, consultan la BD con Prisma y responden JSON o renderizan una vista.
- **Modelos** (`prisma/schema.prisma` y `src/models/`): esquema de la BD y tipos de entrada de cada entidad.
- **Vistas** (`views/`): plantillas Handlebars con un layout base y navegación.

### Flujo de procesamiento

1. `PUT /recordings/:id/audio` recibe el archivo (multipart), revisa su tipo por el contenido, lo guarda con un nombre generado por el servidor y crea su `FileAsset`. La grabación queda en `UPLOADED` y se emite `recording:file`.
2. `POST /recordings/:id/process` lanza un trabajo de Amazon Transcribe sobre el audio en S3, cambia el estado a `PROCESSING` y emite `recording:status`.
3. Un sondeo en segundo plano consulta el trabajo cada 15 segundos. Cuando termina, guarda la transcripción con sus segmentos por hablante, cambia el estado a `DONE` (o `FAILED`) y emite `recording:status`. Si el servidor se reinicia, retoma los trabajos pendientes.
4. `POST /recordings/:id/summarize` manda la transcripción a Claude en Bedrock con la plantilla elegida, guarda el resumen, emite `summary:created` y avisa al dueño por correo.

## Producción en AWS

![Arquitectura de producción](img/arquitectura-produccion.png)

<p class="caption">Arquitectura de producción · cada capa solo acepta tráfico de la anterior</p>

| Pieza | Qué es | Por qué |
| --- | --- | --- |
| CloudFront | Distribución con el certificado de `*.cloudfront.net`, sin caché, que reenvía encabezados, cookies, query y WebSockets; espera al origen 60 s | HTTPS sin dominio propio: ACM no emite certificados para el dominio del ALB |
| Application Load Balancer | Listener HTTP:80 que solo acepta tráfico de CloudFront (security group con su *prefix list*); health check `/health/ready` | Reparte hacia las tareas y saca de servicio a una tarea enferma |
| ECS Fargate | Servicio `recall-api` con 1 tarea ARM64 (0.25 vCPU, 512 MB) y *circuit breaker* con rollback | Sin servidores que administrar; una sola tarea porque Socket.IO no tiene adaptador para varias instancias |
| RDS PostgreSQL 17 | `db.t4g.micro` privada (sin IP pública), cifrada, con TLS verificado; el API usa `recall_app`, dueño solo de su base | El usuario maestro no se usa en el API |
| S3 | Bucket `recall-audio-prod` privado y cifrado, con CORS solo para la URL pública | El audio solo sale con URLs firmadas de minutos |
| SSM Parameter Store | `/recall/prod/*`: `DATABASE_URL`, `JWT_SECRET`, SMTP, Google y `SEED_PASSWORD` | Secretos fuera del repositorio y distintos a los de desarrollo |
| IAM | *Task role* con permisos solo sobre el bucket, Transcribe y el modelo de Bedrock; rol de despliegue que solo asume el environment `production` de GitHub | Ninguna llave de AWS en producción ni en GitHub |
| CloudWatch Logs | `/ecs/recall-api` y `/ecs/recall-tools`, en JSON de pino | El mismo `requestId` de la respuesta sirve para buscar la petición |

El detalle de cada recurso, la tabla de variables por entorno, cómo se armó y la configuración para un cliente nuevo están en la sección **Producción** del README. Costo aproximado: US$1.5 al día encendido (Fargate, RDS, ALB e IP públicas); se apaga después de que se publiquen las calificaciones.

**Después de la entrega final** la infraestructura pasó a **Terraform** (`infra/bootstrap` e `infra/production`). Ahora GitHub Actions corre `terraform plan` en cada Pull Request y, al integrar en `main`, el job `infra` aplica los cambios (o crea todo si no existe) antes del job `deploy`. El workflow manual **Terraform destroy** la apaga por completo para no gastar. La URL de CloudFront cambia cada vez que se recrea, así que la de esta entrega ya no responde. Los detalles están en la sección **Despliegue en AWS** del README.

## Base de datos

La base de datos es relacional (PostgreSQL 17) con 6 tablas definidas en `prisma/schema.prisma`. Las llaves primarias son UUID y las 7 migraciones están versionadas en `prisma/migrations`. En esta entrega se agrega la tabla `FileAsset` (migración `file_assets`), con una relación 1:1 opcional desde `Recording` (audio) y desde `User` (avatar); `Recording.s3Key` pasa a opcional para crear una grabación sin audio y subirlo después.

![Diagrama entidad-relación](img/er.png)

<p class="caption">Diagrama entidad-relación de la versión 4 · en la versión 5 se agrega <code>FileAsset</code> (ver Modelo FileAsset)</p>

### Modelo User

| Campo | Tipo | Notas |
| --- | --- | --- |
| `id` | UUID | Llave primaria |
| `email` | texto, único | Duplicado responde 409 |
| `passwordHash` | texto, opcional | Hash bcrypt de 10 rondas. Nulo para cuentas creadas con Google. Prisma lo omite en todas las consultas, así que nunca llega a una respuesta |
| `name` | texto | Hasta 100 caracteres |
| `role` | enum `USER` · `ADMIN` | `USER` por defecto. Nunca se toma del registro ni de Google |
| `emailVerified` | booleano | `false` por defecto. Pasa a `true` al abrir el enlace de verificación, al restablecer la contraseña o al entrar con Google |
| `createdAt`, `updatedAt` | fecha | Automáticos |

### Modelo AuthToken

| Campo | Tipo | Notas |
| --- | --- | --- |
| `id` | UUID | Llave primaria |
| `userId` | UUID | Dueño del token. Si se borra el usuario, se borran sus tokens (CASCADE) |
| `purpose` | enum `VERIFY_EMAIL` · `RESET_PASSWORD` | Para qué sirve el token |
| `tokenHash` | texto, único | sha256 del token. El token en claro solo viaja en el correo |
| `expiresAt` | fecha | Vencimiento (`VERIFY_TOKEN_TTL` o `RESET_TOKEN_TTL`) |
| `usedAt` | fecha, opcional | Se llena al usarlo; un token con `usedAt` ya no sirve |

### Modelo FileAsset

| Campo | Tipo | Notas |
| --- | --- | --- |
| `id` | UUID | Llave primaria |
| `key` | texto, único | Llave en el almacenamiento, generada por el servidor: `recordings/<userId>/<uuid>.<ext>` o `avatars/<userId>/<uuid>.<ext>`. Nunca sale en una respuesta |
| `kind` | enum `RECORDING_AUDIO` · `AVATAR` | Tipo de archivo |
| `originalName` | texto | Nombre con el que se subió; solo se guarda como dato |
| `mimeType` | texto | El detectado por el contenido, no el que manda el cliente |
| `sizeBytes` | entero | Tamaño en bytes |
| `ownerId` | UUID | Dueño del archivo (`User`) |
| `createdAt` | fecha | Automático |

El archivo **nunca** se guarda en la base de datos: solo sus metadatos. En las respuestas se usa `toPublicFile`, que regresa `{ id, originalName, mimeType, sizeBytes, url, createdAt }`.

### Relaciones

| Relación | Cardinalidad | Explicación |
| --- | --- | --- |
| User → Recording | 1 : N | Un usuario tiene muchas grabaciones; cada grabación pertenece a un solo usuario (`userId`). |
| Recording → Transcription | 1 : 1 | Una grabación tiene a lo más una transcripción; `recordingId` es único. |
| Recording → Summary | 1 : N | Una grabación puede tener varios resúmenes, por ejemplo uno por plantilla. |
| User → AuthToken | 1 : N | Un usuario puede tener tokens de verificación y de recuperación; solo uno vigente por propósito. |
| User → FileAsset | 1 : N | Un usuario es dueño de sus archivos (`ownerId`). |
| Recording → FileAsset | 1 : 1 opcional | El audio de la grabación (`Recording.audioFileId`, único). |
| User → FileAsset (avatar) | 1 : 1 opcional | La foto de perfil (`User.avatarFileId`, único). |

### Índices y reglas

- Índices únicos: `User.email`, `User.avatarFileId`, `Recording.audioFileId`, `FileAsset.key`, `Transcription.recordingId` y `AuthToken.tokenHash`. Un duplicado responde 409.
- Índices de búsqueda: `Recording.userId`, `Summary.recordingId`, `FileAsset.ownerId` y `AuthToken(userId, purpose)`.
- `Recording.status` es un enum: UPLOADED, PROCESSING, DONE, FAILED. `Summary.template` es un enum: MEETING, CLASS, INTERVIEW. `User.role` es un enum: USER, ADMIN.
- Los fragmentos por hablante se guardan en un campo JSON (`segments`) para no crear una tabla extra.
- Los archivos no se guardan en la base de datos, solo sus metadatos en `FileAsset` y la llave del audio en `s3Key`.

### Política de borrado

Borrado físico resuelto en el código. Las llaves foráneas son RESTRICT, así que la base de datos nunca borra en cascada por su cuenta:

| Se elimina | Qué pasa |
| --- | --- |
| Recording | Se borran sus resúmenes, su transcripción, la grabación y el `FileAsset` de su audio, en una transacción. Después se borran del almacenamiento el audio y el JSON de Transcribe. Responde 204. |
| User | Si tiene grabaciones no se elimina: responde 409. Si no, se borran sus `FileAsset` (el avatar) y el usuario en una transacción, y luego sus archivos del almacenamiento. |
| Audio o avatar | `DELETE /recordings/:id/audio` y `DELETE /users/:id/avatar` borran el `FileAsset` y el archivo; la grabación o el usuario se quedan. |
| Transcription / Summary | Se eliminan directamente (no tienen dependientes). Responde 204. |

## Autenticación

### Registro y login con contraseña

- `POST /api/v1/auth/register` recibe `name`, `email` y `password` (8 a 72 caracteres). El esquema es estricto: cualquier otro campo, como `role`, responde 400. El usuario siempre se crea con rol `USER`.
- La contraseña se guarda con **bcrypt** (10 rondas). Nunca se guarda en texto plano y nunca aparece en una respuesta.
- `POST /api/v1/auth/login` devuelve `{ accessToken, tokenType: "Bearer", expiresIn, user }`.
- **Mismo mensaje en el login:** si el correo no existe o la contraseña es incorrecta, responde lo mismo, `401 Incorrect email or password`. Además compara siempre contra un hash bcrypt, aunque el correo no exista, para que el tiempo de respuesta tampoco revele qué correos están registrados.

### Sesión con JWT

| Aspecto | Cómo se hace |
| --- | --- |
| Algoritmo | HS256, firmado con `JWT_SECRET` (mínimo 32 caracteres). Solo se acepta HS256, así que un token con `alg: none` se rechaza |
| Contenido | Solo `sub` (id del usuario), `iat` y `exp`. El rol no va en el token: se lee de la BD en cada petición, así un cambio de rol surte efecto de inmediato |
| Vigencia | `JWT_EXPIRES_IN` (por defecto `1h`). Un token vencido responde `401 Token expired` |
| API | `Authorization: Bearer <token>`. Sin token responde `401 Unauthorized`; un token alterado o firmado con otra clave, `401 Invalid token` |
| Vistas | El mismo JWT en la cookie `recall_session`, con `httpOnly`, `sameSite=lax` y `secure` en producción. Las rutas del API no aceptan la cookie, solo el header, para evitar ataques CSRF |
| Producción | El API se niega a arrancar con el `JWT_SECRET` de ejemplo cuando `NODE_ENV=production` |

### Login con Google

Flujo OAuth 2.0 / OpenID Connect con código de autorización, implementado sin librerías externas:

1. `GET /auth/google` genera un `state` y un `nonce` aleatorios, los guarda en una cookie `httpOnly` de 10 minutos y redirige a Google.
2. Google regresa a la URL de `GOOGLE_CALLBACK_URL` (por defecto `/google_confirm`). El API revisa que el `state` coincida con el de la cookie, cambia el código por el `id_token` y valida el emisor, la audiencia, la vigencia, el `nonce` y que el correo esté **verificado** por Google.
3. Si ya existe un usuario con ese correo, entra a esa cuenta; si no, la crea sin contraseña y con rol `USER`. El rol nunca viene de Google.
4. Abre la misma sesión que el login con contraseña (JWT en la cookie), así que los permisos son idénticos.

Es opcional: sin `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_CALLBACK_URL` el botón «Continuar con Google» no aparece. Las credenciales solo viven en el `.env`.

## Correos

El API se comunica con los usuarios por correo para tres cosas: confirmar que el correo es suyo, recuperar la contraseña sin ayuda de un administrador y avisar cuando su resumen está listo.

### Cómo se envían

- **Un solo módulo:** todo el envío pasa por `src/services/mail.service.ts`, el único lugar que crea el transporte de nodemailer. Expone una función por correo: `sendVerificationEmail`, `sendPasswordResetEmail` y `sendSummaryReadyEmail`. Los controladores no arman HTML ni crean transportes.
- **Plantillas en un solo lugar:** `src/services/mail.templates.ts` tiene el layout común y el contenido de cada correo. Cada correo sale con **versión HTML y versión de texto**, un asunto claro y el nombre del proyecto.
- **Configuración por variables de entorno:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `MAIL_FROM`. Aparecen en `.env.example` sin valores reales; ninguna credencial está en el repositorio.
- **Enlaces con `APP_URL`:** `src/lib/appLink.ts` arma los enlaces de los correos. Ningún dominio está escrito en el código, así que funcionan igual en local y en producción.
- **Si el correo falla, la petición no truena:** el envío nunca lanza un error. La petición responde igual (por ejemplo, el registro crea al usuario) y el log registra un `warn` `Email not sent` con el tipo de correo, el usuario y el motivo. El usuario puede pedir que se le reenvíe el enlace.

### Ver los correos en desarrollo

Se eligió **Mailpit**, un servidor SMTP de pruebas que corre en Docker, no necesita cuenta y no manda nada a internet:

1. `docker compose up -d` levanta Mailpit junto con PostgreSQL (SMTP en el puerto `1025`, interfaz web en el `8025`).
2. En el `.env` se dejan los valores de `.env.example` (`SMTP_HOST=localhost`, `SMTP_PORT=1025`, sin usuario ni contraseña).
3. Los correos aparecen en <http://localhost:8025>, con su versión HTML y su versión de texto.

Para usar Ethereal, Mailtrap o un SMTP real solo cambian las variables `SMTP_*` y `MAIL_FROM`; el código no se toca.

### Correos que envía el API

| Correo | Qué lo dispara | A quién le llega | Por qué |
| --- | --- | --- | --- |
| Verifica tu correo | `POST /auth/register` (o la vista `/register`) y `POST /auth/resend-verification` | A quien se registra | Confirmar que el correo es suyo antes de dejarle subir audio |
| Restablece tu contraseña | `POST /auth/forgot-password`, solo si el correo existe | Al dueño de la cuenta | Recuperar el acceso sin ayuda de un administrador |
| Tu resumen está listo | `POST /summaries` | Al **dueño de la grabación**, aunque el resumen lo cree un administrador, y solo si su correo está verificado | Avisar que ya puede leer el resumen; lleva el título, la plantilla, un extracto y el enlace a la grabación |

### Tokens de un solo uso

La verificación del correo y la recuperación de contraseña usan el mismo mecanismo (`src/lib/oneTimeToken.ts`):

| Paso | Qué se hace |
| --- | --- |
| Generar | `crypto.randomBytes(32).toString("hex")`: 64 caracteres aleatorios. Nunca `Math.random()` ni un JWT con datos del usuario |
| Guardar | En la tabla `AuthToken` se guarda **el sha256 del token**, su propósito, el usuario y la fecha de vencimiento. El token en claro solo viaja en el correo |
| Usar | Se busca por el hash y se marca como usado en una sola operación que exige `usedAt` vacío y `expiresAt` en el futuro. Así, dos peticiones al mismo tiempo no pueden usarlo las dos |
| Invalidar | Pedir un enlace nuevo borra los anteriores sin usar del mismo usuario y propósito |

¿Por qué aquí basta sha256 y en las contraseñas no? Una contraseña la elige una persona y se puede adivinar probando millones de opciones, por eso necesita un algoritmo lento como bcrypt. Un token de 32 bytes aleatorios no se puede adivinar, así que basta un hash rápido para que, si alguien lee la base de datos, no pueda usar los enlaces pendientes.

| Token | Vigencia | Variable |
| --- | --- | --- |
| Verificar correo | 24 horas | `VERIFY_TOKEN_TTL` |
| Restablecer contraseña | 1 hora | `RESET_TOKEN_TTL` |

Un token inventado, vencido o ya usado responde **400** con un mensaje claro: `Invalid token`, `Token expired` o `Token already used`.

### Verificación del correo

- Al registrarse con contraseña, el usuario queda con `emailVerified: false` y recibe el enlace `APP_URL/verify-email?token=…`. `GET /auth/me` incluye `emailVerified`.
- `POST /auth/verify-email` con `{ "token": "…" }` (o abrir el enlace en la vista) marca el correo como verificado y responde 200.
- `POST /auth/resend-verification` (con sesión) invalida el enlace anterior y manda uno nuevo. **Si el correo ya está verificado responde 200 sin enviar nada.**
- Quien entra con Google queda verificado, porque Google exige `email_verified`.
- **Qué puede hacer un usuario sin verificar:** iniciar sesión, ver y editar su perfil, y ver, editar y borrar sus grabaciones. **No puede subir ni procesar audio** (`POST /recordings`, `PUT /recordings/:id/audio`, `POST /recordings/upload-url`, `process` y `summarize`). Esas rutas usan el middleware reutilizable `requireVerifiedEmail`, que responde 403 con un código que el cliente puede distinguir:

```json
{ "error": { "message": "Verifica tu correo para realizar esta acción", "code": "EMAIL_NOT_VERIFIED", "requestId": "…" } }
```

### Recuperar la contraseña

- `POST /auth/forgot-password` con `{ "email": "…" }` responde **siempre 200 con el mismo mensaje** («Si el correo está registrado, recibirás un enlace»), exista o no el correo, y no espera a que salga el correo. Así ni la respuesta ni su tiempo revelan qué correos tienen cuenta.
- Si el correo existe, envía el enlace `APP_URL/reset-password?token=…`, que vence en 1 hora. Pedir otro enlace invalida el anterior.
- `POST /auth/reset-password` con `{ "token": "…", "password": "…" }` valida la contraseña con las mismas reglas que el registro, la guarda con bcrypt, marca el token como usado y responde 200. Después, la contraseña anterior ya no sirve y la nueva sí.
- Un usuario que solo entra con Google (sin contraseña) puede usar este flujo para **crear** una. Restablecer la contraseña también deja el correo verificado, porque abrir el enlace prueba que el correo es suyo.

## Logging

### Qué se registra

- **Un solo logger:** `src/lib/logger.ts` configura pino y se reutiliza en todo el proyecto. En `src/` no queda ningún `console.log`.
- **Una línea por petición:** el middleware `requestLogger` (pino-http) escribe método, ruta, código de respuesta y duración en milisegundos, por ejemplo `POST /api/v1/auth/login 401 167ms`.
- **Id de petición:** se toma del encabezado `X-Request-Id` si el cliente lo manda (y es corto y seguro) o se genera con `crypto.randomUUID()`. Aparece en todas las líneas de esa petición, se regresa en el encabezado `X-Request-Id` y va en el JSON de error como `requestId`.
- **Errores:** el `errorHandler` escribe cada error 500 con su *stack* y el id de petición. La respuesta nunca incluye el *stack*.
- **Formato:** en producción (`NODE_ENV=production`) cada evento sale como una línea JSON; en desarrollo, en un formato legible de una línea.

| Nivel | Cuándo se usa |
| --- | --- |
| `error` | Fallas: errores 500 con su *stack* |
| `warn` | Lo sospechoso o recuperable: respuestas 4xx, login fallido, correo que no salió |
| `info` | Eventos importantes: arranque, registro, correo enviado, correo verificado, contraseña restablecida, respuestas 2xx |
| `debug` | Detalle de desarrollo: por qué se rechazó una petición o qué error de Prisma se tradujo |

El nivel mínimo se elige con `LOG_LEVEL` en el `.env` (`info` por defecto). Para ver más detalle: `LOG_LEVEL=debug`.

### Qué no se registra

Nunca se escriben contraseñas, tokens de sesión, tokens de verificación o de restablecimiento, el encabezado `Authorization` ni las cookies. No se confía en que nadie los imprima: el logger tiene configurada la **redacción** (`redact`) de `password`, `passwordHash`, `token`, `accessToken`, `authorization`, `cookie` y `set-cookie`, que se reemplazan por `[Redacted]`. Además, los parámetros `token`, `code`, `state` y la firma de las URLs firmadas (`signature`, `X-Amz-Signature`, `X-Amz-Credential`) se ocultan en las URLs que se escriben en el log (`/verify-email?token=[Redacted]`). El log del correo lleva el tipo de correo y el id del usuario, nunca el enlace.

## Documentación del API (Swagger)

- `GET /docs` muestra la documentación interactiva (Swagger UI) y `GET /docs/openapi.json` la especificación OpenAPI 3. Ambas son públicas.
- Cada endpoint se documenta con un comentario `@openapi` junto a su ruta, en el archivo de rutas de su módulo. La configuración general (`info`, `servers`, `tags`, `securitySchemes`) está en `src/docs/swagger.ts`, y los esquemas, parámetros y respuestas compartidos en `src/docs/schemas.ts`, reutilizados con `$ref`. Los esquemas de usuario no incluyen la contraseña.
- Los endpoints de las entregas 1 a 4 están documentados y agrupados por módulo, con sus parámetros, ejemplos y cada respuesta posible. Las subidas usan `multipart/form-data` con el campo `format: binary`, así que *Try it out* muestra el selector de archivo; los tipos y el máximo salen de la misma configuración que usa el API (`src/config/files.ts`). Las respuestas 502/503/504 del servicio de terceros, 413/422 de los archivos y 302 de las descargas están en `components` y se reutilizan con `$ref`.
- La autenticación se declara como `bearerAuth` y se aplica solo a las rutas protegidas. Con **Authorize** se pega el `accessToken` de `POST /auth/login` y se pueden probar las rutas protegidas con *Try it out*.
- La especificación se genera tanto con `npm run dev` (archivos `.ts`) como con `npm run build && npm start` (archivos `.js`), porque el `tsconfig.json` conserva los comentarios. En esta entrega se corrigió que en **Windows** `/docs` salía vacío: la ruta de búsqueda usaba `\` y la librería de *glob* solo entiende `/`.

## Servicio de terceros: Amazon Transcribe y Claude en Bedrock

| Endpoint | Servicio | Qué se envía | Qué regresa |
| --- | --- | --- | --- |
| `POST /recordings/:id/process` | Amazon Transcribe | La URI del audio en S3, el idioma y la identificación de hablantes. El audio no pasa por el API | 202 con la grabación en `PROCESSING`; el resultado llega en segundo plano |
| `POST /recordings/:id/summarize` | Claude Haiku 4.5 en Amazon Bedrock | La transcripción con tiempos y hablantes, y las instrucciones de la plantilla. Nada del usuario (ni correo ni nombre) | 201 con el resumen guardado |

- **Un solo módulo:** cada servicio tiene su cliente (`transcribe.client.ts` y `bedrock.client.ts`), creado una sola vez, y todas las llamadas pasan por `callExternal` (`src/services/external.ts`), que mide la duración y traduce los errores. Los controladores nunca llaman al SDK.
- **Tiempo límite y reintentos:** `TRANSCRIBE_TIMEOUT_MS` y `S3_TIMEOUT_MS` (10 s) y `BEDROCK_TIMEOUT_MS` (60 s). Los errores temporales se reintentan con espera (`AWS_MAX_ATTEMPTS=2`, `BEDROCK_MAX_RETRIES=1`).
- **Credenciales:** solo en el `.env` (o en `~/.aws/credentials`), de un usuario de IAM sin acceso a la consola y con la política mínima de `docs/aws/iam-policy.json`. Nunca las llaves de la cuenta principal.

| Qué pasa | Status | `code` |
| --- | --- | --- |
| El servicio respondió con un error (llave inválida, sin permisos, respuesta inválida) | 502 | `EXTERNAL_SERVICE_ERROR` |
| No está disponible (conexión rechazada, saturado, sin credenciales, AWS sin configurar) | 503 | `EXTERNAL_SERVICE_UNAVAILABLE` |
| No respondió a tiempo | 504 | `EXTERNAL_SERVICE_TIMEOUT` |

La respuesta nunca incluye el mensaje ni el *stack* del servicio. El log guarda una línea `error` con el servicio, la operación, la duración, el status y el nombre del error, con el mismo `requestId` de la petición. Para probar las fallas sin AWS basta cambiar una variable: llaves inválidas (502), `BEDROCK_BASE_URL=http://localhost:9` (503) o `BEDROCK_TIMEOUT_MS=1` (504).

## Almacenamiento y archivos

### Dónde se guardan

Todo el acceso a archivos pasa por `src/services/storage.service.ts` (`save`, `getUrl`, `getStream`, `remove`, `exists`, `readText`, `list`), el único lugar que crea el cliente de S3. `STORAGE_DRIVER` elige el driver:

| Driver | Para qué | URL para descargar |
| --- | --- | --- |
| `s3` | El valor de `.env.example` y el de por defecto, para producción y evaluación: nada se escribe en el disco del servidor y Transcribe lee el audio directo del bucket | URL firmada de S3 que vence en `FILE_URL_TTL` (5 min) |
| `local` | Solo para desarrollar sin cuenta de AWS y para el CI; sin transcripción ni subida directa a S3 | `/storage/local/<llave>?expires=…&signature=…`, firmada con HMAC; vencida o alterada responde 403 |

**Por qué S3:** el audio de una reunión pesa decenas de MB, no cabe en la base de datos ni en el disco de un contenedor que se reinicia; S3 cobra por uso, el bucket puede ser totalmente privado y entrega URLs firmadas que vencen. El bucket `recall-audio-dev` tiene Block Public Access, cifrado SSE-S3 y CORS solo para los orígenes del cliente. El README trae el paso a paso del bucket y del usuario de IAM.

### Subida

| Endpoint | Campo | Tipos | Máximo | Permiso |
| --- | --- | --- | --- | --- |
| `PUT /recordings/:id/audio` | `audio` | mp3, wav, m4a, ogg, webm, flac | 25 MB (`MAX_AUDIO_BYTES`) | Dueño o ADMIN, con correo verificado |
| `PUT /users/:id/avatar` | `avatar` | png, jpeg, webp | 2 MB (`MAX_AVATAR_BYTES`) | El mismo usuario o ADMIN |

- multer recibe el archivo **en memoria** (nunca en el disco del servidor) con el límite de tamaño, y `file-type` detecta el tipo real por los primeros bytes: un `.exe` renombrado a `.png` se rechaza. Tipos y máximos están en un solo lugar (`src/config/files.ts`).
- El nombre lo genera el servidor (`<uuid>.<extensión detectada>`); el nombre original solo se guarda como dato.
- Si ya había archivo, primero se guarda el nuevo y luego se borra el anterior. Al reemplazar el audio se borra la transcripción y la grabación vuelve a `UPLOADED`.

| Caso | Status | `code` |
| --- | --- | --- |
| Excede el tamaño | 413 | `FILE_TOO_LARGE` |
| Tipo no permitido o contenido que no coincide | 422 | `INVALID_FILE_TYPE` |
| Falta el archivo o viene en otro campo | 400 | `FILE_REQUIRED` |

### Consulta, descarga y eliminación

| Archivo | Acceso | Ruta | Por qué |
| --- | --- | --- | --- |
| Foto de perfil | Pública, sin sesión | `GET /users/:id/avatar` → 302 a una URL firmada corta | Se muestra en cualquier `<img>` y no revela nada privado |
| Audio | Privado: dueño o ADMIN (401, 403, 404) | `GET /recordings/:id/audio` → 302 a una URL firmada de 5 minutos, `inline` o `attachment` con `?download=true` | Es la voz de una reunión o clase: nunca hay una URL pública permanente |

Lo público es la **ruta** del avatar, no el objeto: el bucket sigue privado y el objeto sin firma responde `AccessDenied`. `GET /recordings/:id` (y el listado) traen `audioFile`, y `GET /users/:id` y `GET /auth/me` traen `avatar`, sin la llave interna. `DELETE /recordings/:id/audio` y `DELETE /users/:id/avatar` borran el archivo y su `FileAsset`, con un log `info` por borrado; después el `GET` responde 404.

## Tiempo real

Socket.IO corre en el mismo puerto que el API: `src/index.ts` crea el servidor con `http.createServer(app)` y `src/realtime/io.ts` monta Socket.IO encima (es el único que crea el `Server`). El CORS es el mismo del API (`CORS_ORIGINS`).

**Autenticación:** cada conexión pasa por `io.use`, que toma el token de `handshake.auth.token` o de la cookie `recall_session` de las vistas, y lo valida con la **misma función que `requireAuth`** (`userFromToken`). Sin token, con un token inválido o vencido, o con un usuario borrado, la conexión se rechaza con `connect_error` y `data: { code: "UNAUTHORIZED" }`. Si pasa, el socket entra a `user:<id>` y, si es ADMIN, a `role:admin`. Cada conexión y desconexión queda en el log con `userId` y `socketId`, nunca con el token.

| Evento | Dirección | Quién lo recibe o lo envía | Qué lo dispara | Contenido |
| --- | --- | --- | --- | --- |
| `recording:status` | servidor → cliente | `user:<dueño>`, `recording:<id>` y `role:admin` | `process` (`PROCESSING`), el fin de Transcribe (`DONE` / `FAILED`) y subir audio nuevo (`UPLOADED`) | `{ recordingId, status, errorMessage? }` |
| `summary:created` | servidor → cliente | igual | `summarize` y `POST /summaries` | `{ recordingId, summaryId, template }` |
| `recording:file` | servidor → cliente | igual | subir, reemplazar o borrar el audio | `{ recordingId, action }` |
| `recording:join` / `recording:leave` | cliente → servidor | el dueño o un ADMIN | — | `{ recordingId }` → ack `{ ok }` o `{ ok: false, code: INVALID_ID / NOT_FOUND / FORBIDDEN }` |

- Los eventos se emiten desde los **servicios**, después de guardar en la BD, a las tres rooms en una sola llamada: un socket que está en varias recibe el evento una vez. Nunca se usa `io.emit` a todos.
- Los payloads solo llevan ids, estado y plantilla: ni correos, ni tokens, ni llaves del almacenamiento. El estado completo sigue en REST (`GET /recordings/:id`).
- La vista de detalle se conecta con la cookie, hace `recording:join` y, con cada evento, reemplaza solo las secciones que cambiaron, sin cortar el reproductor.
- `npm run socket:demo` es un cliente de consola: inicia sesión con un usuario del seed, se une a una grabación y muestra los eventos; `--no-token` y `--bad-token` muestran el rechazo.

## Pruebas automatizadas

Las pruebas usan **Vitest** y **Supertest**, viven en `tests/` (fuera de `src/`) y corren con `npm test`; `npm run test:coverage` agrega el reporte de cobertura. Usan su propia base de datos (`recall_test`, que se crea y migra sola), un entorno fijo (JWT de prueba, driver local en una carpeta temporal, logs apagados) y sustituyen con `vi.mock` el correo, Amazon Transcribe y Bedrock: no mandan correos ni llaman a AWS.

| Tipo | Archivos | Qué cubren |
| --- | --- | --- |
| Unitarias | 10 | Configuración de producción (variables obligatorias sin mostrar valores, `TRUST_PROXY`), JWT (alterado, expirado, `alg: none`), bcrypt, tokens de un solo uso, matriz de permisos, esquemas zod, validación de archivos por contenido, `errorHandler` (Prisma, multer y 500 sin *stack*), clasificación 502/503/504 del servicio de terceros y que `info.version` de OpenAPI sea igual a la de `package.json` |
| Integración (HTTP) | 5 | Registro, login y token expirado; 403 por rol y por dueño; CRUD de grabaciones, transcripciones y resúmenes con sus 400, 404 y 409; avatar y audio (público, privado, URL firmada, 413, 422); health checks y CORS |
| Integración (tiempo real) | 1 | Servidor real en un puerto aleatorio con `socket.io-client`: rechazo `UNAUTHORIZED`, códigos de `recording:join` y eventos que llegan al dueño y al administrador, y no a otro usuario |
| Humo | 1 | La base de pruebas y el flujo mínimo de registro y login |

**Resultado** (CI de `main`, 6 de diciembre): 170 pruebas en 19 archivos, todas en verde. Cobertura de `src/`: **66.7 % de líneas**, 64.4 % de sentencias, 61.7 % de funciones y 49.2 % de ramas; los módulos de seguridad (tokens, contraseñas, permisos y esquemas) tienen 100 % de líneas. En el CI corren en el job **Pruebas y cobertura**, que deja la tabla de cobertura en el resumen del workflow y sube el reporte como artifact.

## Roles y permisos

| Rol | Descripción |
| --- | --- |
| Invitado | Persona sin sesión. Solo puede registrarse, iniciar sesión y consultar `/health`. |
| Usuario (USER) | Rol por defecto al registrarse. Administra únicamente sus propias grabaciones, transcripciones y resúmenes. |
| Administrador (ADMIN) | Soporte y moderación: ve y administra los recursos de todos los usuarios y puede eliminar usuarios. |

El rol solo lo cambia un administrador con `PATCH /users/:id` y `{ "role": "ADMIN" }`. El primer administrador viene del seed (Sebastián Macías) o se asigna directamente en la base de datos.

### Matriz de permisos

«Propios» significa que la acción solo se permite sobre recursos del mismo usuario; sobre los de otro responde 403.

| Acción | Invitado | Usuario | Admin | Dónde se aplica |
| --- | --- | --- | --- | --- |
| Registrarse e iniciar sesión | Sí | Sí | Sí | Rutas públicas |
| Ver su perfil (`GET /auth/me`) | No | Sí | Sí | `requireAuth` |
| Listar usuarios | No | No | Sí | `requireRole("ADMIN")` |
| Ver o editar usuario | No | Propio | Todos | `requireSelfOrAdmin` |
| Cambiar el rol de un usuario | No | No | Sí | `updateUser` |
| Eliminar usuario | No | No | Sí | `requireRole("ADMIN")` |
| Listar grabaciones | No | Propias | Todas | Filtro en `getRecordings` |
| Crear grabación | No | A su nombre | Para cualquier usuario | `assertCanAccess` |
| Subir o procesar audio | No | Con el correo verificado | Con el correo verificado | `requireVerifiedEmail` (403 `EMAIL_NOT_VERIFIED`) |
| Subir, descargar o borrar el audio | No | De sus grabaciones | Todos | `requireRecordingAccess` y `findRecordingOr404` |
| Ver la foto de perfil | Sí (pública) | Sí | Sí | Ruta antes de `requireAuth` |
| Subir o borrar la foto de perfil | No | La suya | Todas | `requireSelfOrAdmin` |
| Conectarse por Socket.IO | No | Sí | Sí | `io.use` (`UNAUTHORIZED`) |
| `recording:join` | No | Sus grabaciones | Todas | `assertCanAccess` (`FORBIDDEN`) |
| Ver, editar, procesar o eliminar grabación | No | Propias | Todas | `findRecordingOr404` |
| Transcripciones y resúmenes | No | De sus grabaciones | Todos | `assertCanAccess` |
| Vistas web | No | Sus datos | Todos los datos | `viewAuth` y los mismos filtros |

Orden de las respuestas: primero 401 (sin sesión válida) y 400 (datos inválidos). En grabaciones, transcripciones y resúmenes sigue 404 (no existe) y luego 403 (no es tuyo). En `/users/:id`, un usuario normal recibe 403 con cualquier id que no sea el suyo, exista o no.

## REST API

Todas las rutas usan el prefijo `/api/v1` (excepto `/health` y las vistas). Las respuestas exitosas tienen la forma `{ data, message }` y los errores `{ error: { message, details?, code?, requestId } }`. `requestId` es el mismo del encabezado `X-Request-Id` y de las líneas del log de esa petición.

### Endpoints

| Módulo | Método y ruta | Acceso | Respuestas |
| --- | --- | --- | --- |
| Health | `GET /health` | Público | 200 |
| Health | `GET /health/live` | Público | 200 con la versión desplegada |
| Health | `GET /health/ready` | Público | 200 si la base responde en 2 s; 503 si no |
| Docs | `GET /docs` · `GET /docs/openapi.json` | Público | Swagger UI y la especificación OpenAPI 3 |
| Auth | `POST /auth/register` | Público | 201 (rol USER); 400; 409 correo duplicado |
| Auth | `POST /auth/login` | Público | 200 con `accessToken`; 400; 401 genérico |
| Auth | `GET /auth/me` | Sesión | 200 (incluye `emailVerified`); 401 |
| Auth | `POST /auth/verify-email` | Público | 200; 400 token inválido, vencido o usado |
| Auth | `POST /auth/resend-verification` | Sesión | 200 (si ya está verificado, 200 sin enviar nada); 401 |
| Auth | `POST /auth/forgot-password` | Público | Siempre 200 con el mismo mensaje |
| Auth | `POST /auth/reset-password` | Público | 200; 400 token inválido, vencido o usado, o contraseña que no cumple las reglas |
| Users | `GET /users` | ADMIN | 200; 401; 403 |
| Users | `GET /users/:id` · `PATCH /users/:id` | Propio o ADMIN | 200; 400; 401; 403; 404; 409 correo duplicado |
| Users | `DELETE /users/:id` | ADMIN | 204; 401; 403; 404; 409 con grabaciones |
| Recordings | `GET /recordings` · `GET /recordings/:id` | Propias o ADMIN | 200; 400; 401; 403; 404 |
| Recordings | `GET /recordings/:id/summaries` · `/transcription` | Propias o ADMIN | 200 (rutas anidadas); 401; 403; 404 |
| Recordings | `POST /recordings` | Propias o ADMIN, con correo verificado | 201; 400; 401; 403 (incluye `EMAIL_NOT_VERIFIED`); 404 |
| Recordings | `PATCH /:id` · `DELETE /:id` | Propias o ADMIN | 200 / 204; 400; 401; 403; 404 |
| Recordings | `POST /recordings/:id/process` | Propias o ADMIN, con correo verificado | 202; 401; 403 (incluye `EMAIL_NOT_VERIFIED`); 404; 409; 502/503/504 |
| Recordings | `POST /recordings/:id/summarize` | Propias o ADMIN, con correo verificado | 201; 400; 401; 403; 404; 409 sin transcripción; 422; 502/503/504 |
| Recordings | `POST /recordings/upload-url` | Correo verificado | 201 URL firmada para subir directo a S3; 503 con el driver local |
| Archivos | `PUT /recordings/:id/audio` | Propias o ADMIN, con correo verificado | 201; 400 `FILE_REQUIRED`; 401; 403; 404; 409 en `PROCESSING`; 413 `FILE_TOO_LARGE`; 422 `INVALID_FILE_TYPE` |
| Archivos | `GET /recordings/:id/audio` · `DELETE` | Propias o ADMIN | 302 a la URL firmada / 204; 401; 403; 404 |
| Archivos | `PUT /users/:id/avatar` · `DELETE` | Propio o ADMIN | 201 / 204; 400; 401; 403; 404; 413; 422 |
| Archivos | `GET /users/:id/avatar` | Público | 302 a la URL firmada; 404 |
| Transcriptions | `GET` · `GET /:id` · `POST` · `PATCH /:id` · `DELETE /:id` | De sus grabaciones o ADMIN | 200 / 201 / 204; 400; 401; 403; 404; 409 si la grabación ya tiene transcripción |
| Summaries | `GET` · `GET /:id` · `POST` · `PATCH /:id` · `DELETE /:id` | De sus grabaciones o ADMIN | 200 / 201 / 204; 400; 401; 403; 404 |

Los listados aceptan filtros validados: `?status=&userId=` en recordings, `?recordingId=&template=` en summaries y `?recordingId=` en transcriptions.

### Validaciones y errores

- El middleware reutilizable `validate({ body, params, query })` corre antes del controlador con esquemas zod: obligatorios, tipos, longitudes, formatos (correo, UUID, código de idioma), rangos y enums. Un campo desconocido también es error.
- Una petición inválida responde 400 e indica en `details` qué campo falló y por qué.
- El `errorHandler` central traduce los errores de Prisma: P2002 → 409, P2025 → 404, P2003 → 409, P2023 → 400. Nunca responde con el stack ni con el código de la BD; ese detalle se escribe en el log con el id de la petición.
- Las rutas inexistentes responden 404 en JSON.

## Vistas

| Ruta | Vista | Acceso |
| --- | --- | --- |
| `GET /register` · `POST /register` | Crear cuenta: nombre, correo y contraseña. Valida cada campo, responde 409 si el correo ya existe, crea un `USER`, abre la sesión y redirige al inicio | Público |
| `GET /login` · `POST /login` · `POST /logout` | Iniciar y cerrar sesión, con enlace al registro y botón de Google si está configurado | Público |
| `GET /auth/google` · `GET /google_confirm` | Inicio y regreso del login con Google | Público |
| `GET /verify-email?token=…` | Destino del enlace del correo de verificación: verifica la cuenta y avisa si el enlace no sirve | Público |
| `GET /forgot-password` · `POST /forgot-password` | Pedir el enlace para restablecer la contraseña (enlace «¿Olvidaste tu contraseña?» del login) | Público |
| `GET /reset-password?token=…` · `POST /reset-password` | Formulario para escribir la contraseña nueva | Público |
| `POST /resend-verification` | Botón «Reenviar enlace» del aviso de correo sin verificar | Sesión |
| `GET /` | Inicio: conteos y últimas grabaciones | Sesión (sus datos) |
| `GET /recordings` · `GET /recordings/:id` | Listado con filtro por estado y detalle con reproductor de audio, transcripción y resúmenes. El detalle se actualiza en vivo con Socket.IO | Sesión (propias, o todas si es ADMIN) |
| `GET /recordings/:id/audio` | Audio de la grabación para el reproductor (302 a la URL firmada) | Sesión (propias, o todas si es ADMIN) |
| `GET /users` | Usuarios con su rol y su número de grabaciones | ADMIN |

Sin sesión, las vistas protegidas redirigen a `/login`. La barra muestra la foto de perfil, el nombre y el rol, y oculta «Usuarios» a quien no es administrador.

## Datos de prueba y colección

### Seed

`npm run seed` (`prisma/seed.ts`) limpia las tablas y vuelve a cargar los mismos registros en una transacción, por lo que se puede correr varias veces sin errores ni duplicados: 7 usuarios, 8 grabaciones (con los 4 estados), 5 transcripciones, 6 resúmenes de las 3 plantillas y 4 archivos. Los archivos de `seed/assets/` (dos avatares PNG y un audio WAV de 14 segundos con voz en español) se suben con `storage.service`, así que funcionan con el driver local y con S3: avatares de Sebastián y de Emilio, y audio en «Clase de Cálculo» (lista para procesar) y en «Clase de Bases de Datos». Todos los usuarios usan la contraseña `Recall2026!`, guardada con bcrypt, y tienen el correo verificado para que las pruebas no se bloqueen, excepto Laura Sánchez (`laura.sanchez@recall.app`), que queda con el correo **sin verificar** para probar el 403 `EMAIL_NOT_VERIFIED`. Sebastián Macías es `ADMIN`; los demás, `USER`.

### Colección de Postman

`docs/api.postman_collection.json` tiene **173 peticiones** en 13 carpetas: Health, Auth, Verificación de correo, Recuperar contraseña, Users, Recordings, Servicio de terceros, Transcriptions, Summaries, Correo del proyecto (resumen listo), Permisos, Archivos y Errores generales. La URL base está en la variable `{{baseUrl}}`, y los tokens de admin y de usuario se guardan solos al correr la carpeta Auth.

Contra producción corre con el entorno `docs/postman/production.postman_environment.json`: 139 peticiones y 0 fallas (evidencia 32). La carpeta **Archivos** (32 peticiones) sube, reemplaza, consulta, descarga y borra el audio y el avatar, y prueba 413, 422 (tipo no permitido y `.exe` renombrado), 400, 401 y 403; sus archivos de prueba están en `docs/postman-files/` y newman corre con `--working-dir docs/postman-files`. La carpeta **Servicio de terceros** prueba `process`, `summarize` y la subida directa a S3; sin AWS (como en el CI) acepta 503 `EXTERNAL_SERVICE_UNAVAILABLE`.

Las tres carpetas de correo (34 peticiones) **necesitan Mailpit** (`docker compose up -d`): el token solo viaja en el correo, así que la colección lo lee de la API de Mailpit (variable `{{mailpitUrl}}`). Registran un usuario nuevo, leen su correo, usan el enlace y comprueban los casos de error: token inexistente, token ya usado, enlace anterior invalidado por un reenvío, `forgot-password` con un correo inexistente (el mismo 200 genérico), contraseña débil, la contraseña anterior que deja de servir y la acción sin verificar (403 `EMAIL_NOT_VERIFIED`, con la usuaria del seed). El usuario que crean se borra al final. El token expirado no se automatiza: se prueba a mano con `VERIFY_TOKEN_TTL=5s`.

| Caso de seguridad | Respuesta esperada |
| --- | --- |
| Registro con `role: "ADMIN"` en el body | 400, indica el campo `role` |
| Login sin contraseña | 400, indica el campo `password` |
| Contraseña incorrecta y correo inexistente | 401 con exactamente la misma respuesta |
| La contraseña nunca aparece en las respuestas | Registro, login, perfil y usuarios no contienen `password` |
| Sin token (perfil, crear grabación, eliminar usuario y listados) | 401 `Unauthorized` |
| Token alterado: `sub` cambiado al del admin | 401 `Invalid token` |
| Token alterado: firma modificada | 401 `Invalid token` |
| Token sin firma (`alg: none`) | 401 `Invalid token` |
| Token firmado con otra clave | 401 `Invalid token` |
| Usuario intenta acciones de otro o de admin | 403 |

Los tokens alterados se generan en el *pre-request* a partir de un token real, así que la prueba siempre ataca un token válido del mismo servidor. El **token expirado** no se puede automatizar en Postman sin esperar a que venza, así que se prueba a mano con `JWT_EXPIRES_IN` corto (ver Evidencia 4).

## Pruebas y evidencia

Las pruebas de las evidencias 1 a 9 (salvo la 2, repetida el 11 de noviembre con la colección final) se corrieron el 5 de noviembre de 2026 en una base PostgreSQL 17 desechable, con las 5 migraciones aplicadas y los datos del seed. Las imágenes de terminal son la salida real de los comandos, y las de las vistas son capturas del navegador con la aplicación en ejecución.

### Entrega 2: autenticación y permisos

#### Calidad y migraciones

![Lint, typecheck, migraciones, seed y build](img/evidencias/prueba-calidad.png)

<p class="caption">Evidencia 1 · ESLint y TypeScript sin errores; la base queda idéntica a <code>schema.prisma</code></p>

#### Colección de Postman

Corrieron las 129 peticiones con newman: 242 aserciones y ninguna falla (newman cuenta 133 requests porque 4 son consultas a Mailpit de los scripts). Esta evidencia se repitió el 11 de noviembre de 2026, con el código final de `main` y Mailpit en Docker. La imagen muestra una selección de los casos de seguridad, las tres carpetas de correo y el resumen de toda la colección.

![Colección de Postman](img/evidencias/prueba-newman.png)

<p class="caption">Evidencia 2 · Casos de seguridad, flujos de correo y resumen de las 129 peticiones</p>

#### Vista de registro

![Registro probado con curl](img/evidencias/prueba-registro.png)

<p class="caption">Evidencia 3 · El registro crea la cuenta e inicia sesión; rechaza el correo duplicado, los datos inválidos y el formulario alterado con <code>role=ADMIN</code></p>

<div class="pair"><img class="evidence" src="img/evidencias/vista-login.jpg" alt="Login con enlace al registro"><img class="evidence" src="img/evidencias/vista-registro.jpg" alt="Formulario de registro"></div>

<p class="caption">Evidencia 3a · Login con el enlace «Crear cuenta» y formulario de registro</p>

<div class="pair"><img class="evidence" src="img/evidencias/vista-registro-duplicado.jpg" alt="Correo ya registrado"><img class="evidence" src="img/evidencias/vista-registro-exitoso.jpg" alt="Cuenta creada"></div>

<p class="caption">Evidencia 3b · Correo ya registrado (409) y cuenta nueva con la sesión abierta como Usuario</p>

#### Token expirado

![Token expirado](img/evidencias/prueba-expirado.png)

<p class="caption">Evidencia 4 · Con <code>JWT_EXPIRES_IN=3s</code>, el mismo token funciona al inicio y 5 segundos después responde 401</p>

#### Login y permisos en las vistas

<div class="pair"><img class="evidence" src="img/evidencias/vista-login-incorrecto.jpg" alt="Login incorrecto"><img class="evidence" src="img/evidencias/vista-grabaciones-usuario.jpg" alt="Grabaciones de Ana López"></div>

<p class="caption">Evidencia 5 · Contraseña incorrecta con mensaje genérico, y Ana López (USER) ve solo sus 2 grabaciones</p>

<div class="pair"><img class="evidence" src="img/evidencias/vista-403-usuario.jpg" alt="403 en Usuarios"><img class="evidence" src="img/evidencias/vista-usuarios-admin.jpg" alt="Usuarios como administrador"></div>

<p class="caption">Evidencia 6 · Ana López recibe 403 en «Usuarios»; Sebastián Macías (ADMIN) ve la lista con los roles</p>

![Detalle como administrador](img/evidencias/vista-detalle-admin.jpg)

<p class="caption">Evidencia 7 · El administrador abre una grabación de Ana López</p>

#### Login con Google

<div class="pair"><img class="evidence" src="img/evidencias/vista-google-login.png" alt="Login con el botón de Google"><img class="evidence" src="img/evidencias/vista-google-cuentas.png" alt="Selección de cuenta de Google"></div>

<p class="caption">Evidencia 8 · El botón «Continuar con Google» en <code>/login</code> redirige a Google, que pide elegir la cuenta</p>

![Sesión abierta con Google](img/evidencias/vista-google-sesion.png)

<p class="caption">Evidencia 9 · Al volver del callback la sesión queda abierta con el rol Usuario (<code>USER</code>), el rol por defecto: nunca viene de Google</p>

<p class="nota"><strong>Credenciales:</strong> el login con Google requiere las credenciales OAuth del proyecto, que no se suben al repositorio. Se prueba en local con <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> y <code>GOOGLE_CALLBACK_URL</code> en el <code>.env</code> (ver README).</p>

### Entrega 3: correos, logging y Swagger

Las evidencias 10 a 17 se corrieron el 10 de noviembre de 2026 con `npm run build && npm start`, una base PostgreSQL 17 desechable con las 6 migraciones y el seed, y Mailpit en Docker. Las imágenes de terminal son la salida real de los comandos y las de Mailpit y Swagger son capturas del navegador.

#### Flujos de correo de punta a punta

Un script recorre los tres flujos contra el API y lee los enlaces reales desde la API de Mailpit: registro y verificación, recuperación de contraseña y el correo «Tu resumen está listo». Resultado: **28 verificaciones, 28 correctas**.

![Flujos de correo](img/evidencias-e3/prueba-flujos-correo.png)

<p class="caption">Evidencia 10 · Verificación (token válido, inventado, usado e invalidado al reenviar), recuperación de contraseña y correo propio</p>

#### Correos en Mailpit

![Bandeja de Mailpit](img/evidencias-e3/mailpit-bandeja.jpg)

<p class="caption">Evidencia 11 · Los correos que recibió la usuaria de prueba: dos de verificación (el segundo, del reenvío), el de recuperación y el de resumen listo</p>

<div class="pair"><img class="evidence" src="img/evidencias-e3/correo-verificacion.jpg" alt="Correo de verificación"><img class="evidence" src="img/evidencias-e3/correo-restablecer.jpg" alt="Correo para restablecer la contraseña"></div>

<p class="caption">Evidencia 12 · «Verifica tu correo» (vence en 1 día) y «Restablece tu contraseña» (vence en 1 hora), con el enlace armado con <code>APP_URL</code></p>

<div class="pair"><img class="evidence" src="img/evidencias-e3/correo-resumen-listo.jpg" alt="Correo Tu resumen está listo"><img class="evidence" src="img/evidencias-e3/correo-texto.png" alt="Versión de texto del correo"></div>

<p class="caption">Evidencia 13 · «Tu resumen está listo» le llega a la dueña de la grabación aunque el resumen lo creó un administrador; a la derecha, su versión de texto</p>

#### Correo verificado obligatorio, probado desde Swagger

![403 EMAIL_NOT_VERIFIED desde Swagger](img/evidencias-e3/swagger-403-email-not-verified.jpg)

<p class="caption">Evidencia 14 · Con <b>Authorize</b> y el token de una cuenta sin verificar, <i>Try it out</i> en <code>POST /recordings</code> responde 403 <code>EMAIL_NOT_VERIFIED</code> con el <code>requestId</code> igual al encabezado <code>X-Request-Id</code></p>

#### Logs

![Logs en desarrollo](img/evidencias-e3/logs-desarrollo.png)

<p class="caption">Evidencia 15 · Una línea por petición con su id. Con Mailpit apagado, el registro responde 201 y queda un <code>warn</code> <code>Email not sent</code> con el motivo</p>

![Logs en producción](img/evidencias-e3/logs-produccion.png)

<p class="caption">Evidencia 16 · En producción cada evento es una línea JSON. El cliente mandó <code>X-Request-Id: demo-req-0001</code>, una contraseña, un token y una cookie: el id se respeta y ninguno de los secretos aparece</p>

Además, se buscaron en las líneas del log de todas las pruebas las contraseñas usadas, el prefijo de los JWT (`eyJhbGci`), `Bearer`, `token=` y la cookie `recall_session=`: **ninguna aparece**.

#### Documentación interactiva

![Authorize en Swagger](img/evidencias-e3/swagger-authorize.jpg)

<p class="caption">Evidencia 17 · <code>/docs</code> con la sesión autorizada (<code>bearerAuth</code>) y los endpoints agrupados por módulo</p>

### Entrega 4: servicio de terceros, archivos y tiempo real

Las evidencias 18 a 22 se corrieron el 29 de noviembre de 2026 con `npm run build && npm start`, una base PostgreSQL 17 desechable con las 7 migraciones y el seed. Las de archivos y la colección usan `STORAGE_DRIVER=local`, como el CI. La de tiempo real usa el driver de S3 contra un servidor local que simula S3 y Transcribe (`AWS_ENDPOINT_URL_S3` y `AWS_ENDPOINT_URL_TRANSCRIBE`), para ver el cambio `PROCESSING → DONE` sin gastar en AWS; con las llaves reales el flujo es el mismo. Las imágenes de terminal son la salida real de los comandos y las de las vistas son capturas del navegador.

#### Archivos: subida, descarga y errores

![Pruebas de archivos](img/evidencias-e4/prueba-archivos.png)

<p class="caption">Evidencia 18 · Subida y reemplazo, el archivo dentro de la grabación, descarga privada (302 a la URL firmada, <code>inline</code> o <code>attachment</code>), avatar público, errores 413, 422 (texto, <code>.exe</code> renombrado e imagen como audio), 400, 401 y 403, y 404 después de borrar</p>

#### Tiempo real con npm run socket:demo

![Eventos en tiempo real](img/evidencias-e4/prueba-tiempo-real.png)

<p class="caption">Evidencia 19 · La dueña y el administrador reciben <code>PROCESSING</code>, <code>DONE</code> (15 s después, del sondeo en segundo plano), el resumen nuevo y el cambio de audio, una vez cada uno. Ana López recibe <code>FORBIDDEN</code> al unirse y ningún evento; sin token o con un token inválido, <code>UNAUTHORIZED</code></p>

#### Vista de detalle y Swagger

![Detalle con reproductor](img/evidencias-e4/vista-detalle-audio.jpg)

<p class="caption">Evidencia 20 · Detalle de una grabación con el avatar en el encabezado, el indicador «en vivo», el reproductor de audio (14 s, del seed) y la transcripción por hablante</p>

![Subida multipart en Swagger](img/evidencias-e4/swagger-subida-audio.jpg)

<p class="caption">Evidencia 21 · <code>PUT /recordings/{id}/audio</code> en Swagger con <i>Try it out</i>: cuerpo <code>multipart/form-data</code> con selector de archivo, tipos y máximo</p>

#### Colección de Postman

![Colección de Postman](img/evidencias-e4/prueba-newman.png)

<p class="caption">Evidencia 22 · Carpeta Servicio de terceros sin AWS (503 <code>EXTERNAL_SERVICE_UNAVAILABLE</code>), carpeta Archivos y resumen: 173 peticiones y 318 aserciones, sin fallas</p>

Además, en el log de todas estas pruebas no aparece ninguna contraseña, JWT ni token de un solo uso (la misma revisión que hace el CI), y las firmas de las URLs firmadas salen como `[Redacted]`.

### Entrega final: producción y recorrido del pipeline

Las evidencias 23 a 32 se tomaron el 6 y el 7 de diciembre de 2026 contra la URL pública y en GitHub. Las de producción de antes del merge del PR #81 muestran la versión `1.0.0` y el SHA `e178830`; las de después, `1.0.1` y `2dcfc2d`.

#### El API en producción

<div class="pair"><img class="evidence" src="img/evidencias-final/prod-health-ready.png" alt="/health/ready en producción"><img class="evidence" src="img/evidencias-final/prod-health-live.png" alt="/health/live en producción"></div>

<p class="caption">Evidencia 23 · <code>https://dh70cid773wxv.cloudfront.net/health/ready</code> responde <code>ok</code> (la base de datos responde) y <code>/health/live</code> devuelve la versión desplegada (SHA del commit de <code>main</code>)</p>

![Swagger en producción](img/evidencias-final/prod-swagger.png)

<p class="caption">Evidencia 24 · <code>/docs</code> en producción, con el servidor apuntando a la URL pública</p>

#### Recorrido del pipeline: un PR roto que GitHub no deja integrar

Para probar la protección de `main` se abrió el PR #81, que cambia la versión de la documentación del API (`info.version`) a `1.0.1` **sin** cambiar `package.json`. La prueba de consistencia de las pruebas unitarias lo detecta.

![Prueba roja en el job](img/evidencias-final/pipeline-prueba-roja-log.png)

<p class="caption">Evidencia 25 · El job <b>Pruebas y cobertura</b> falla: <code>expected '1.0.1' to be '1.0.0'</code> en <code>tests/unit/openapi-version.test.ts</code>; los demás jobs pasan y el despliegue se salta</p>

![PR bloqueado](img/evidencias-final/pipeline-pr-bloqueado.png)

<p class="caption">Evidencia 26 · En el PR, los checks requeridos en rojo y <b>Merging is blocked</b>: GitHub no deja integrar</p>

![PR corregido](img/evidencias-final/pipeline-pr-corregido.png)

<p class="caption">Evidencia 27 · Después de <code>npm version patch --no-git-tag-version</code> (<code>package.json</code> también en <code>1.0.1</code>) todos los checks pasan; solo falta la aprobación del otro integrante</p>

#### Merge y despliegue continuo

Con la aprobación del otro integrante, el PR #81 se integró en `main` y el workflow corrió completo, incluido el despliegue.

![Despliegue en Actions](img/evidencias-final/actions-despliegue.png)

<p class="caption">Evidencia 28 · La corrida de CI del merge del #81 en <code>main</code> (<code>2dcfc2d</code>): los 4 jobs de verificación y <b>Despliegue a producción (ECS)</b> en verde, con la URL pública</p>

<div class="pair"><img class="evidence" src="img/evidencias-final/produccion-docs-version.png" alt="/docs con la versión 1.0.1"><img class="evidence" src="img/evidencias-final/produccion-health-live.png" alt="/health/live con el SHA nuevo"></div>

<p class="caption">Evidencia 29 · En producción, <code>/docs</code> ya muestra <code>Recall API 1.0.1</code> y <code>/health/live</code> devuelve <code>2dcfc2d</code>, el SHA del merge</p>

#### Protección de `main`

<div class="pair"><img class="evidence" src="img/evidencias-final/proteccion-main.png" alt="Regla de protección de main"><img class="evidence" src="img/evidencias-final/proteccion-main-2.png" alt="Checks obligatorios de la regla"></div>

<p class="caption">Evidencia 30 · La regla de <code>main</code>: PR obligatorio con 1 aprobación, la rama al día y los 5 checks requeridos</p>

![Push directo rechazado](img/evidencias-final/push-rechazado.png)

<p class="caption">Evidencia 31 · Un <code>git push</code> directo a <code>main</code> se rechaza: <code>GH006: Protected branch update failed</code></p>

#### Colección de Postman contra producción

<img class="evidence" src="img/evidencias-final/prueba-newman-produccion.png" alt="Colección contra producción" style="max-height: 720px; width: auto">

<p class="caption">Evidencia 32 · La colección con el entorno de producción: 139 peticiones y 247 aserciones, <b>0 fallas</b>, con Bedrock y S3 reales y los errores 400, 401, 403, 404, 409, 413 y 422. Las carpetas de correo se saltan porque en producción no hay Mailpit; la colección borra lo que crea</p>

## Requisitos del curso

| Requisito | Cómo lo cubre Recall | Estado |
| --- | --- | --- |
| Base de datos | PostgreSQL 17 con Prisma: 6 tablas relacionadas, índices únicos y 7 migraciones versionadas. | Hecho |
| Validaciones | Middleware `validate` con zod para body, params y query; errores por campo con status 400. | Hecho |
| MVC | Modelos (Prisma + tipos), vistas (Handlebars) y controladores, conectados por rutas por módulo. | Hecho |
| Vistas | Handlebars: registro, login, inicio, listado y detalle de grabaciones, y usuarios, con datos reales y permisos. | Hecho |
| Autenticación y permisos | Registro y login propios con bcrypt y JWT; roles `USER` y `ADMIN` con matriz de permisos en el API y las vistas; correo verificado para subir audio. | Hecho |
| Login con proveedor | Google con OAuth 2.0 / OpenID Connect: vincula por correo verificado o crea un `USER`. | Hecho |
| Correos | nodemailer con Mailpit en desarrollo: verificación de correo, recuperación de contraseña y «Tu resumen está listo». | Hecho |
| Archivos | Audio (privado) y foto de perfil (pública) con multer y validación por contenido, en S3 o en disco local; metadatos en `FileAsset`; descarga con URLs firmadas y borrado. | Hecho |
| Servicio de terceros | Amazon Transcribe (transcripción) y Claude Haiku 4.5 en Amazon Bedrock (resúmenes), en un solo módulo con tiempo límite y errores 502/503/504; además Google y S3. | Hecho |
| Tiempo real (websockets) | Socket.IO autenticado en el mismo puerto: estado de la grabación, resúmenes nuevos y cambios de audio a las rooms del dueño, de la grabación y de los administradores; la vista se actualiza sin recargar. | Hecho |
| Despliegue | AWS: CloudFront, ALB, ECS Fargate, RDS privada, S3 y SSM; URL pública con HTTPS. | Hecho (esta entrega) |
| CI/CD | GitHub Actions: lint, build, pruebas con cobertura, colección, SonarQube y despliegue continuo con OIDC; `main` protegida. | Hecho (esta entrega) |
| Pruebas | 170 pruebas automatizadas (unitarias, integración HTTP y Socket.IO), 66.7 % de líneas cubiertas. | Hecho (esta entrega) |

## Flujo de trabajo y CI/CD

- Ramas por funcionalidad (por ejemplo `auth_jwt`, `dev_emi_three`) que llegan a `main` por Pull Request revisado por el otro integrante. Nadie trabaja directo en `main`.
- El commit que se evalúa en cada entrega se etiqueta en `main`: `entrega-1`, `entrega-2`, `entrega-3`, `entrega-4` y `entrega-final`.
- `main` está protegida: solo entra por PR con la aprobación del otro integrante y con los checks requeridos en verde (lint, typecheck y build, **Pruebas y cobertura**, colección de Postman y SonarQube).
- En la entrega 3, cada requisito tuvo su issue (#9 a #18) y su rama, integrada por PR a `main` con `Closes #n`. En la entrega 4, los issues #31 a #39 siguieron el mismo flujo, sobre la integración inicial de AWS (`feature/aws-s3-transcribe-bedrock`). En la entrega final, los issues #52 a #66.

| Workflow | Qué revisa |
| --- | --- |
| `ci.yml` | ESLint; `prisma validate`, typecheck, build y `npm audit` informativo; un job **Pruebas y cobertura** con PostgreSQL de servicio (`npm run test:coverage`, reporte como artifact); con un PostgreSQL y un Mailpit de servicio y `STORAGE_DRIVER=local` aplica las migraciones, corre el seed dos veces (con sus archivos), arranca el API, corre la colección de Postman con newman (`--working-dir docs/postman-files`), revisa que las vistas muestren datos con una sesión real, valida la especificación OpenAPI con redocly y revisa que el log no tenga contraseñas ni tokens. |
| `sonarqube.yml` | Análisis de SonarQube Cloud (bugs, code smells, duplicación, vulnerabilidades y cobertura de las pruebas) con quality gate: si no pasa, el workflow falla. |
| `ci.yml` → job `deploy` | Solo en push a `main` y después de que pasen los demás jobs: credenciales temporales de AWS por OIDC, imágenes del API y de tools a ECR, migraciones con una tarea de ECS, actualización del servicio y smoke test que compara `/health/live` con el SHA desplegado. Si la versión nueva no pasa el health check, ECS regresa a la anterior. |
| `docker.yml` | Comprueba en cada PR que el Dockerfile construye (no publica: las imágenes que se despliegan las sube el job `deploy` a ECR). |

## Consideraciones

### Seguridad y privacidad

- Las grabaciones contienen voces y datos personales, por lo que aplica la Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP).
- El usuario debe contar con el consentimiento de las personas grabadas.
- Las contraseñas se guardan con bcrypt y `passwordHash` nunca sale en una respuesta. El login no revela qué correos existen.
- `JWT_SECRET`, la contraseña del SMTP, las credenciales de Google y las de AWS solo viven en el `.env`, que está en `.gitignore`. El `.env.example` trae un `JWT_SECRET` de desarrollo que se rechaza en producción.
- En producción no hay `.env` ni llaves de AWS: los secretos están en SSM Parameter Store, la tarea usa un *task role* y GitHub despliega por OIDC. El repositorio es público, así que la contraseña de los usuarios de prueba de producción se entrega aparte.
- AWS: usuario de IAM propio del API con la política mínima (`docs/aws/iam-policy.json`), nunca las llaves de la cuenta principal; bucket privado con Block Public Access y cifrado; el audio solo se entrega con URLs firmadas de minutos.
- Archivos: el nombre lo genera el servidor, el tipo se revisa por el contenido y el tamaño tiene un máximo. Los eventos en tiempo real solo llevan ids y van a las rooms del dueño, nunca a todos.
- `npm run seed` vacía las tablas: se usa solo en desarrollo.
- Los enlaces de los correos son de un solo uso, vencen y en la BD solo se guarda su sha256. Ni los tokens ni las contraseñas se escriben en el log.

### Costos

- Producción cuesta alrededor de US$1.5 al día encendida (Fargate, RDS, ALB e IP públicas). Se puede pausar (servicio en 0 tareas y RDS detenida) y se apaga después de las calificaciones.
- Google OAuth y Mailpit no tienen costo; en producción el correo sale por Gmail SMTP.
- S3, Transcribe y Bedrock cobran por uso. La capa gratuita de AWS cubre las pruebas del proyecto (Transcribe incluye 60 minutos al mes el primer año) y un resumen con Claude Haiku 4.5 cuesta fracciones de centavo. El máximo de 25 MB por audio acota el gasto por archivo, y el CI y el desarrollo usan el driver local para no gastar.
- GitHub Actions y SonarQube Cloud son gratuitos para este uso.

### Próximos pasos

| Entrega | Pendientes |
| --- | --- |
| Entrega final | Hecha en esta versión: producción en AWS, CI/CD con despliegue continuo y pruebas automatizadas. |
| Después del curso | Varias instancias con el adaptador de Redis de Socket.IO y una cola para el sondeo de Transcribe; paginación; límite de solicitudes en las subidas y en `forgot-password`; borrar el JSON de Transcribe con una regla de ciclo de vida del bucket; y un dominio propio. |
