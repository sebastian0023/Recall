variable "aws_region" {
  description = "Región del bucket de state y de toda la infraestructura de Recall."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Prefijo de los nombres y valor de la etiqueta Project."
  type        = string
  default     = "recall"
}

variable "environment" {
  description = "Environment de GitHub que puede asumir los roles de apply y de despliegue."
  type        = string
  default     = "production"
}

# GitHub arma el claim sub con el formato inmutable (owner@id/repo@id): renombrar el repositorio o la cuenta
# no le da acceso a otro repositorio que tome el nombre viejo. Se consulta con:
#   gh api repos/<owner>/<repo>/actions/oidc/customization/sub
variable "github_sub_prefix" {
  description = "Prefijo del claim sub de los tokens OIDC de este repositorio (sub_claim_prefix)."
  type        = string
  default     = "repo:sebastian0023@130592260/Recall@1420141762"
}
