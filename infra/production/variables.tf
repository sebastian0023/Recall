variable "aws_region" {
  description = "Región de toda la infraestructura."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Prefijo de los nombres y valor de la etiqueta Project. Debe coincidir con el del bootstrap."
  type        = string
  default     = "recall"
}

variable "deletion_protection" {
  description = "Protección contra borrado de RDS. El workflow Destroy la apaga antes de destruir."
  type        = bool
  default     = true
}

variable "db_instance_class" {
  description = "Tipo de instancia de RDS."
  type        = string
  default     = "db.t4g.micro"
}

variable "extra_cors_origins" {
  description = "Orígenes de otros clientes web, además de la URL pública: https://dominio, sin / al final. Van al CORS del API y del bucket."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for origin in var.extra_cors_origins : can(regex("^https://[^/]+$", origin))])
    error_message = "Cada origen debe ser https://dominio, sin ruta ni / al final."
  }
}

variable "log_retention_days" {
  description = "Días que CloudWatch guarda los logs del API y de la tarea de tools."
  type        = number
  default     = 30
}

# ---------------------------------------------------------------------------------------------------------------------
# Valores que Terraform no puede generar. Llegan de los secrets del environment production de GitHub (TF_VAR_*).
# Son efímeros y van a argumentos de solo escritura (value_wo): nunca quedan en el plan ni en el state.
# Como Terraform no puede comparar un valor que no guarda, solo los vuelve a escribir cuando cambia secrets_version:
# después de cambiar un secret en GitHub, sube la variable TF_SECRETS_VERSION y vuelve a correr el pipeline.
# ---------------------------------------------------------------------------------------------------------------------

variable "secrets_version" {
  description = "Versión de los valores de GitHub. Subirla vuelve a escribir los 8 parámetros en SSM."
  type        = number
  default     = 1
}

variable "smtp_host" {
  description = "Servidor SMTP (SMTP_HOST)."
  type        = string
  ephemeral   = true

  validation {
    condition     = length(trimspace(var.smtp_host)) > 0
    error_message = "Falta SMTP_HOST en los secrets del environment production."
  }
}

variable "smtp_port" {
  description = "Puerto SMTP (SMTP_PORT)."
  type        = string
  ephemeral   = true

  validation {
    condition     = can(regex("^[0-9]{1,5}$", var.smtp_port))
    error_message = "SMTP_PORT debe ser un número de puerto (por ejemplo 465 o 587)."
  }
}

variable "smtp_secure" {
  description = "TLS desde el inicio de la conexión SMTP (SMTP_SECURE): true o false."
  type        = string
  ephemeral   = true

  validation {
    condition     = contains(["true", "false"], var.smtp_secure)
    error_message = "SMTP_SECURE debe ser true o false."
  }
}

variable "smtp_user" {
  description = "Usuario SMTP (SMTP_USER)."
  type        = string
  ephemeral   = true
  sensitive   = true

  validation {
    condition     = length(trimspace(var.smtp_user)) > 0
    error_message = "Falta SMTP_USER en los secrets del environment production."
  }
}

variable "smtp_pass" {
  description = "Contraseña SMTP (SMTP_PASS)."
  type        = string
  ephemeral   = true
  sensitive   = true

  validation {
    condition     = length(var.smtp_pass) > 0
    error_message = "Falta SMTP_PASS en los secrets del environment production."
  }
}

variable "mail_from" {
  description = "Remitente de los correos (MAIL_FROM)."
  type        = string
  ephemeral   = true

  validation {
    condition     = length(trimspace(var.mail_from)) > 0
    error_message = "Falta MAIL_FROM en los secrets del environment production."
  }
}

variable "google_client_id" {
  description = "Client ID de OAuth de Google (GOOGLE_CLIENT_ID)."
  type        = string
  ephemeral   = true

  validation {
    condition     = length(trimspace(var.google_client_id)) > 0
    error_message = "Falta GOOGLE_CLIENT_ID en los secrets del environment production."
  }
}

variable "google_client_secret" {
  description = "Client secret de OAuth de Google (GOOGLE_CLIENT_SECRET)."
  type        = string
  ephemeral   = true
  sensitive   = true

  validation {
    condition     = length(var.google_client_secret) > 0
    error_message = "Falta GOOGLE_CLIENT_SECRET en los secrets del environment production."
  }
}
