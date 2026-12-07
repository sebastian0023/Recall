-- Bootstrap de la base de producción en RDS (issue #53). Se corre UNA sola vez, con el usuario maestro (recall_admin),
-- conectado a la base "postgres". Crea el usuario del API y su base:
--   * recall_app: puede iniciar sesión y es dueño SOLO de la base "recall" (puede migrar y leer/escribir sus tablas);
--     no es superusuario, no crea bases ni roles y no es rds_superuser.
--   * recall: la base del API; nadie más puede conectarse a ella.
-- El usuario maestro no lo usa el API: solo sirve para este paso.
--
-- La contraseña de recall_app NO está en este archivo: llega por la variable de entorno APP_DB_PASSWORD.
-- Ejemplo (la contraseña maestra se lee de Secrets Manager a PGPASSWORD; ninguna se escribe en la terminal):
--   docker run --rm -i -e PGPASSWORD -e APP_DB_PASSWORD postgres:17 \
--     psql "host=<endpoint> port=5432 dbname=postgres user=recall_admin sslmode=require" < docs/aws/rds-setup.sql

-- Cualquier error detiene el script con un código distinto de 0
\set ON_ERROR_STOP on

\getenv app_pass APP_DB_PASSWORD
\if :{?app_pass}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Falta la variable de entorno APP_DB_PASSWORD'; END $$;
\endif

CREATE ROLE recall_app LOGIN PASSWORD :'app_pass' NOSUPERUSER NOCREATEDB NOCREATEROLE;

-- Desde PostgreSQL 16, para crear una base cuyo dueño es otro rol hay que ser miembro de ese rol
GRANT recall_app TO CURRENT_USER;
CREATE DATABASE recall OWNER recall_app;

-- Solo recall_app (dueño) y el maestro pueden conectarse a la base
REVOKE ALL ON DATABASE recall FROM PUBLIC;
