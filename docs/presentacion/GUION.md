# Presentación final de Recall: estructura, guion de la demo y repaso

Duración total: **10 minutos**. La demo se hace en vivo contra producción (`https://dh70cid773wxv.cloudfront.net`); el video de respaldo se usa solo si producción no responde.

| Bloque | Tiempo | Presenta | Diapositivas |
| --- | --- | --- | --- |
| 1. El proyecto | 1 min | Emilio | 1–2 |
| 2. Demo en vivo | 4 min | Emilio (maneja) · Sebastián (narra la parte de AWS) | 3 |
| 3. Arquitectura y decisiones | 3 min | **Sebastián** | 4–7 |
| 4. Calidad y despliegue | 1 min | Emilio | 8–9 |
| 5. Cierre | 1 min | Ambos | 10 |

La rúbrica pide que **los dos presenten una parte**: Sebastián lleva la arquitectura y el despliegue; Emilio, el proyecto, la demo y la calidad. Cada uno debe poder contestar preguntas de la parte del otro (ver [Repaso](#repaso-antes-de-presentar)).

## Diapositivas

| # | Título | Contenido | Notas para quien presenta |
| --- | --- | --- | --- |
| 1 | Recall | Logo, nombre del proyecto, integrantes, materia y la URL pública | «Recall convierte el audio de reuniones, clases y entrevistas en transcripciones y resúmenes, sin comprar un dispositivo.» |
| 2 | El problema y la solución | Problema (tomar notas y escuchar a la vez; las alternativas piden hardware de USD 150+ o están en inglés). Solución: subir el audio → Amazon Transcribe → resumen con Claude en Bedrock, con avisos en tiempo real | Un ejemplo concreto: una clase de 50 minutos que queda como transcripción por hablante y un resumen por plantilla |
| 3 | Demo en vivo | Solo la URL de producción en grande | Cambiar a la ventana del navegador (ver [Guion de la demo](#guion-de-la-demo-4-minutos)) |
| 4 | Arquitectura de producción | Diagrama de la issue #58: CloudFront (HTTPS) → ALB → ECS Fargate (1 tarea) → RDS PostgreSQL privado; S3 privado; Transcribe y Bedrock; SSM Parameter Store | Seguir el camino de una petición de izquierda a derecha |
| 5 | Por qué AWS (ECS + RDS + CloudFront) y no Render | HTTPS sin dominio propio con `*.cloudfront.net` (ACM no emite certificados para `*.elb.amazonaws.com`); la tarea usa un *task role*, sin llaves; RDS privado solo accesible desde la tarea; S3, Transcribe y Bedrock en la misma cuenta y región | Mencionar el plan B (Render + Neon) y por qué no se usó |
| 6 | Seguridad y secretos | Secretos en SSM, distintos a los de desarrollo; usuario `recall_app` de la base (no el maestro); OIDC entre GitHub y AWS (sin llaves guardadas en GitHub); CORS con lista de orígenes, nunca `*`; bucket privado con URLs firmadas de minutos | Relacionarlo con las penalizaciones que se evitaron |
| 7 | Decisiones y límites | Una sola tarea (Socket.IO sin adaptador para varias instancias y el sondeo de Transcribe); CloudFront corta a los 60 s; costo aproximado de USD 40–50 al mes sin capa gratuita | Ver la sección «Problemas conocidos» del README |
| 8 | Calidad | 170 pruebas con Vitest y Supertest (unitarias, integración HTTP y Socket.IO), 66.7 % de líneas cubiertas, 100 % en tokens, contraseñas, permisos y esquemas; colección de Postman de 173 peticiones, también contra producción | Mostrar la tabla de cobertura del resumen del workflow |
| 9 | CI/CD | Jobs `lint`, `build`, `test` (Pruebas y cobertura) y `deploy`; `main` protegida: el PR no se puede mergear si falla un check; el merge despliega en ECS. Capturas del recorrido de la issue #64 (PR roto → corrección → merge → deploy) | «Un cambio llega a producción solo si pasan todas las pruebas y otro integrante lo aprueba» |
| 10 | Cierre | Qué se logró, qué sigue (escalar con el adaptador de Redis, paginación, borrar el JSON de Transcribe con una regla del bucket), agradecimiento y preguntas | — |

## Guion de la demo (4 minutos)

**Ventanas abiertas antes de empezar:**

- **A:** navegador normal con la sesión de **Ana López** (`USER`), en la lista de grabaciones.
- **B:** ventana de incógnito con la sesión de **Sebastián Macías** (`ADMIN`).
- **C:** pestaña con `/docs` (Swagger), ya con **Authorize** y el token de Ana.
- Archivos a la mano: `seed/assets/clase-calculo.wav` (audio con voz en español) y `docs/postman-files/programa.png` (un `.exe` renombrado).

| Tiempo | Dónde | Acción | Qué se ve | Qué decir |
| --- | --- | --- | --- | --- |
| 0:00 | A | Mostrar la lista de Ana | Solo sus grabaciones | «Cada usuario ve solo lo suyo; el rol se lee de la base en cada petición.» |
| 0:15 | A | Abrir **Usuarios** escribiendo `/users` en la barra | Página 403 | «La lista de usuarios es solo para administradores.» |
| 0:25 | B | Abrir **Usuarios** como Sebastián | La lista con los roles | «El administrador sí la ve.» |
| 0:35 | C | `POST /recordings` con `{ "title": "" }` | 400 con `details` del campo `title` | «Las validaciones responden qué campo falló.» |
| 0:50 | C | `POST /recordings` con `{ "title": "Demo en vivo" }` | 201 con la grabación (sin audio) | Copiar el `id` |
| 1:00 | C | `PUT /recordings/{id}/audio` con `programa.png` | 422 `INVALID_FILE_TYPE`, «Detected application/x-msdownload» | «El tipo se revisa por el contenido: un `.exe` con extensión `.png` no pasa.» |
| 1:15 | C | `PUT /recordings/{id}/audio` con `clase-calculo.wav` | 201 con los metadatos del archivo | «El nombre lo genera el servidor y el archivo queda en un bucket privado.» |
| 1:30 | A y B | Abrir la grabación «Demo en vivo» en las dos ventanas | Reproductor de audio e indicador «en vivo» en ambas | «Las dos sesiones están conectadas por Socket.IO con su propio token.» |
| 1:45 | A | Clic en **Transcribir** | En **las dos ventanas** el estado pasa a «Procesando» sin recargar | «El servidor avisó a la dueña y al administrador; a otros usuarios no les llega.» |
| 2:00 | — | Mientras Transcribe trabaja (unos 30–60 s) | — | Sebastián: «El audio no pasa por el API: Transcribe lo lee directo de S3, con el permiso del *task role* de ECS.» |
| 2:45 | A y B | Esperar el cambio | El estado pasa a «Lista» y aparece la transcripción por hablante en las dos ventanas | «El sondeo en segundo plano vio el fin del trabajo y emitió `recording:status`.» |
| 3:00 | A | **Generar resumen con IA**, plantilla Clase | Aparece el resumen; en B aparece al mismo tiempo | «Claude Haiku 4.5 en Bedrock; el evento `summary:created` actualizó la otra sesión.» |
| 3:30 | A | **Descargar audio** | Se descarga el archivo | «El audio es privado: la URL está firmada y vence en 5 minutos.» |
| 3:45 | — | Volver a las diapositivas | — | «Esto corre en AWS; Sebastián explica cómo.» |

Si **Transcribir** tarda más de lo esperado, seguir con el resumen sobre una grabación del seed que ya tenga transcripción («Clase de Bases de Datos») y volver al final a mostrar el estado «Lista».

## Antes de presentar (el mismo día)

- [ ] `https://dh70cid773wxv.cloudfront.net/health/ready` responde 200 y `/docs` muestra la versión actual.
- [ ] Iniciar sesión con Ana y con Sebastián usando la contraseña de producción del README.
- [ ] Probar una vez el flujo completo (subir, transcribir y resumir) para confirmar los permisos de S3, Transcribe y Bedrock del *task role*.
- [ ] Si se quiere subir desde la vista (**Subir grabación**), confirmar que el CORS del bucket incluye el dominio de CloudFront: esa forma sube el archivo directo a S3. Si no, subir por Swagger como dice el guion.
- [ ] Borrar las grabaciones de pruebas anteriores para que la lista de Ana se vea limpia (no correr `npm run seed` en producción salvo que sea lo planeado: borra todo).
- [ ] Tener el video de respaldo abierto en otra pestaña, listo para reproducir.
- [ ] Zoom del navegador al 125 % y notificaciones apagadas.

## Video de respaldo

- Grabar el mismo guion contra producción, de 3 a 4 minutos, con la Barra de juegos de Windows (`Win + Alt + R`) u OBS, mostrando la URL de CloudFront en la barra del navegador.
- Narrar en vivo o agregar subtítulos con lo que dice la columna «Qué decir».
- Guardarlo fuera del repositorio (por ejemplo, en Drive o YouTube como no listado) y poner el enlace en el README y en el documento.

## Repaso antes de presentar

Preguntas que cualquiera de los dos debe poder contestar. Las respuestas de infraestructura se confirman con la configuración final de Sebastián (issues #53 a #57).

| Pregunta | Respuesta corta |
| --- | --- |
| ¿Qué es el *task role* y por qué no hay llaves de AWS en producción? | Es un rol de IAM que ECS le da a la tarea; el SDK de AWS toma credenciales temporales de ahí. No hay `AWS_ACCESS_KEY_ID` en ningún lado, y el rol solo tiene los permisos mínimos (S3 del bucket, Transcribe y el modelo de Bedrock) |
| ¿Por qué CloudFront delante del ALB? | Para tener HTTPS sin dominio propio: CloudFront ya trae certificado para `*.cloudfront.net`, y ACM no emite certificados para el dominio del ALB. El ALB solo acepta tráfico que venga de CloudFront |
| ¿Cómo entra GitHub Actions a AWS? | Con OIDC: AWS confía en los tokens que firma GitHub para este repositorio y rama, y entrega credenciales temporales. No hay llaves guardadas como secretos |
| ¿Qué impide que un PR despliegue o que algo roto llegue a producción? | `main` está protegida: solo entra por PR aprobado y con los checks en verde (incluido **Pruebas y cobertura**), y el job `deploy` solo corre en `main` después de `test`. Un `git push` directo a `main` se rechaza |
| ¿Qué cubren las pruebas? | Unitarias de seguridad (JWT, bcrypt, tokens de un solo uso, permisos, esquemas), validación de archivos y manejo de errores; integración HTTP de auth, roles, CRUD, archivos, health y CORS; y Socket.IO con un servidor real. 66.7 % de líneas |
| ¿Por qué una sola tarea? | Socket.IO no comparte las salas entre instancias sin un adaptador (Redis), y el sondeo de Transcribe se haría dos veces |
| ¿Dónde viven los secretos? | En SSM Parameter Store, distintos a los de desarrollo; la tarea los lee al arrancar. El repositorio solo tiene `.env.example` sin valores reales |
| ¿Cómo se evita un evento privado para todos? | Los eventos van a las salas del dueño, de la grabación y de administradores; nunca se usa `io.emit`. Unirse a la sala de una grabación revisa el permiso (`FORBIDDEN`) |
