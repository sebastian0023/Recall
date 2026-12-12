# Configuración secreta del API en SSM Parameter Store (/recall/prod/*). Las task definitions los leen al arrancar
# (bloque secrets): nunca aparecen en la definición, en el log ni en GitHub.
#
# - Generados aquí (random_password): JWT_SECRET, SEED_PASSWORD y la contraseña de recall_app. Viven en el state,
#   que está en un bucket privado, cifrado y solo accesible para los roles de Terraform.
# - Llegan de GitHub (variables efímeras): SMTP_*, MAIL_FROM y GOOGLE_*. Van con value_wo y no quedan en el state.

locals {
  ssm_prefix   = "/${var.project_name}/prod"
  ssm_arn_base = "arn:aws:ssm:${var.aws_region}:${data.aws_caller_identity.current.account_id}:parameter${local.ssm_prefix}"

  # Nombre → tipo. Estático para que for_each no dependa de valores efímeros
  github_parameters = {
    SMTP_HOST            = "String"
    SMTP_PORT            = "String"
    SMTP_SECURE          = "String"
    SMTP_USER            = "SecureString"
    SMTP_PASS            = "SecureString"
    MAIL_FROM            = "String"
    GOOGLE_CLIENT_ID     = "String"
    GOOGLE_CLIENT_SECRET = "SecureString"
  }

  # Efímero: solo se puede usar en argumentos de solo escritura
  github_values = {
    SMTP_HOST            = var.smtp_host
    SMTP_PORT            = var.smtp_port
    SMTP_SECURE          = var.smtp_secure
    SMTP_USER            = var.smtp_user
    SMTP_PASS            = var.smtp_pass
    MAIL_FROM            = var.mail_from
    GOOGLE_CLIENT_ID     = var.google_client_id
    GOOGLE_CLIENT_SECRET = var.google_client_secret
  }
}

data "aws_caller_identity" "current" {}

resource "random_password" "jwt_secret" {
  length  = 64
  special = false
}

# En producción el seed exige al menos 12 caracteres y distinta de la de desarrollo (prisma/seed-password.ts)
resource "random_password" "seed" {
  length  = 24
  special = false
}

# Sin caracteres especiales: va dentro de DATABASE_URL sin codificar
resource "random_password" "app_db" {
  length  = 32
  special = false
}

resource "aws_ssm_parameter" "jwt_secret" {
  name  = "${local.ssm_prefix}/JWT_SECRET"
  type  = "SecureString"
  value = random_password.jwt_secret.result
}

resource "aws_ssm_parameter" "seed_password" {
  name  = "${local.ssm_prefix}/SEED_PASSWORD"
  type  = "SecureString"
  value = random_password.seed.result
}

# La lee prisma/bootstrap-db.ts para crear recall_app (o actualizarle la contraseña) antes de migrar
resource "aws_ssm_parameter" "app_db_password" {
  name  = "${local.ssm_prefix}/APP_DB_PASSWORD"
  type  = "SecureString"
  value = random_password.app_db.result
}

# verify-full: pg comprueba el certificado de RDS con el CA que trae la imagen (NODE_EXTRA_CA_CERTS en el Dockerfile)
resource "aws_ssm_parameter" "database_url" {
  name  = "${local.ssm_prefix}/DATABASE_URL"
  type  = "SecureString"
  value = "postgresql://recall_app:${random_password.app_db.result}@${aws_db_instance.main.address}:${aws_db_instance.main.port}/recall?sslmode=verify-full"
}

resource "aws_ssm_parameter" "github" {
  for_each = local.github_parameters

  name             = "${local.ssm_prefix}/${each.key}"
  type             = each.value
  value_wo         = local.github_values[each.key]
  value_wo_version = var.secrets_version
}
