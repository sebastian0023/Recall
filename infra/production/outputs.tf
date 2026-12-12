output "app_url" {
  description = "URL pública (cliente, API en /api/v1, Swagger en /docs). Cambia cada vez que se recrea CloudFront."
  value       = local.app_url
}

output "google_callback_url" {
  description = "Agregar como URI de redireccionamiento autorizado en el cliente OAuth de Google Cloud Console."
  value       = "${local.app_url}/google_confirm"
}

output "cluster_name" {
  description = "Cluster de ECS."
  value       = aws_ecs_cluster.main.name
}

output "service_name" {
  description = "Servicio de ECS del API."
  value       = aws_ecs_service.api.name
}

output "ecr_repository_url" {
  description = "Repositorio de las imágenes del API y de tools."
  value       = aws_ecr_repository.api.repository_url
}

output "db_endpoint" {
  description = "Host de RDS (privado: solo se alcanza desde las tareas)."
  value       = aws_db_instance.main.address
}
