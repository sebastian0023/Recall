# Producción de Recall: CloudFront (HTTPS) → ALB → ECS Fargate → RDS, con S3, SSM y CloudWatch.
# Terraform es dueño de la infraestructura; el job deploy de .github/workflows/ci.yml es dueño de las versiones de la
# app (imagen, migraciones y revisión del servicio). Ver README, sección «Despliegue en AWS».

locals {
  # Sin dominio propio: la URL pública es la de CloudFront, que cambia cada vez que se recrea la distribución
  app_domain = aws_cloudfront_distribution.main.domain_name
  app_url    = "https://${local.app_domain}"

  # El API (CORS_ORIGINS y Socket.IO) y el bucket (subidas con URL firmada) aceptan los mismos orígenes
  cors_origins = concat([local.app_url], var.extra_cors_origins)

  bedrock_model_id = "us.anthropic.claude-haiku-4-5-20251001-v1:0"
}
