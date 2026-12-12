# Imágenes, logs, cluster, task definitions y servicio.
#
# Reparto con el pipeline: Terraform registra una revisión de cada task definition con toda la configuración
# (variables, secretos, roles, logs) y la imagen de arranque `:bootstrap`, que no existe. El job deploy toma la última
# revisión de cada familia, le cambia la imagen por la del commit y la registra. Por eso el servicio ignora
# task_definition y desired_count: Terraform lo crea con 0 tareas y el deploy lo deja en 1 con la imagen real.

locals {
  image_repository = aws_ecr_repository.api.repository_url
  bootstrap_image  = "${local.image_repository}:bootstrap"

  # Configuración común del API y de la tarea de tools (la misma app, el mismo entorno)
  common_environment = [
    { name = "NODE_ENV", value = "production" },
    { name = "LOG_LEVEL", value = "info" },
    { name = "APP_URL", value = local.app_url },
    { name = "CORS_ORIGINS", value = join(",", local.cors_origins) },
    { name = "TRUST_PROXY", value = "2" }, # CloudFront y el ALB
    { name = "AWS_REGION", value = var.aws_region },
    { name = "STORAGE_DRIVER", value = "s3" },
    { name = "S3_BUCKET", value = aws_s3_bucket.audio.bucket },
    { name = "BEDROCK_MODEL_ID", value = local.bedrock_model_id },
    { name = "MAIL_BLOCKED_DOMAINS", value = "recall.app" }, # no manda correos a los usuarios del seed
    { name = "GOOGLE_CALLBACK_URL", value = "${local.app_url}/google_confirm" },
  ]

  common_secrets = concat(
    [
      { name = "DATABASE_URL", valueFrom = aws_ssm_parameter.database_url.arn },
      { name = "JWT_SECRET", valueFrom = aws_ssm_parameter.jwt_secret.arn },
    ],
    [for name, parameter in aws_ssm_parameter.github : { name = name, valueFrom = parameter.arn }],
  )
}

resource "aws_ecr_repository" "api" {
  name                 = "${var.project_name}-api"
  image_tag_mutability = "MUTABLE" # tools apunta siempre a la última; las del API son por SHA y no se reescriben
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }
}

# Las imágenes viejas ocupan espacio que se paga: se quedan las 20 más recientes
resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Conservar las 20 imagenes mas recientes"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 20
      }
      action = { type = "expire" }
    }]
  })
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/${var.project_name}-api"
  retention_in_days = var.log_retention_days
}

resource "aws_cloudwatch_log_group" "tools" {
  name              = "/ecs/${var.project_name}-tools"
  retention_in_days = var.log_retention_days
}

resource "aws_ecs_cluster" "main" {
  name = var.project_name

  setting {
    name  = "containerInsights"
    value = "disabled" # cobra por métrica; los logs y las métricas básicas de ECS bastan
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${var.project_name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.api_task.arn

  # Graviton: más barato que x86. El job deploy construye la imagen en un runner ARM
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([{
    name      = "api"
    image     = local.bootstrap_image
    essential = true

    portMappings = [{ containerPort = 3000, protocol = "tcp" }]

    environment = concat(local.common_environment, [
      { name = "PORT", value = "3000" },
      { name = "APP_VERSION", value = "bootstrap" }, # el job deploy pone el SHA del commit
    ])

    secrets = local.common_secrets

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.api.name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "api"
      }
    }
  }])
}

# Tarea de una sola ejecución (etapa tools del Dockerfile). Por defecto corre `npm run db:release`: crea o actualiza
# recall_app y su base con el usuario maestro (prisma/bootstrap-db.ts) y aplica las migraciones. El seed se lanza a mano
resource "aws_ecs_task_definition" "tools" {
  family                   = "${var.project_name}-tools"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.api_task.arn # el seed sube archivos al bucket

  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([{
    name      = "tools"
    image     = "${local.image_repository}:tools"
    essential = true

    environment = concat(local.common_environment, [
      { name = "DB_HOST", value = aws_db_instance.main.address },
      { name = "DB_PORT", value = tostring(aws_db_instance.main.port) },
      { name = "DB_ADMIN_USER", value = aws_db_instance.main.username },
    ])

    secrets = concat(local.common_secrets, [
      { name = "SEED_PASSWORD", valueFrom = aws_ssm_parameter.seed_password.arn },
      { name = "APP_DB_PASSWORD", valueFrom = aws_ssm_parameter.app_db_password.arn },
      # Una llave del JSON del secreto que administra RDS ({"username": ..., "password": ...})
      { name = "DB_ADMIN_PASSWORD", valueFrom = "${aws_db_instance.main.master_user_secret[0].secret_arn}:password::" },
    ])

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.tools.name
        awslogs-region        = var.aws_region
        awslogs-stream-prefix = "tools"
      }
    }
  }])
}

resource "aws_ecs_service" "api" {
  name            = "${var.project_name}-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  launch_type     = "FARGATE"

  # 0 al crear (aún no hay imagen); el job deploy lo pone en 1. Una sola tarea: Socket.IO no tiene adaptador para varias
  desired_count = 0

  # Reemplazo sin cortes: la tarea nueva arranca y pasa el health check antes de apagar la vieja
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = data.aws_subnets.default.ids
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3000
  }

  propagate_tags = "SERVICE"

  lifecycle {
    ignore_changes = [task_definition, desired_count]
  }

  depends_on = [aws_lb_listener.http, aws_iam_role_policy.ecs_execution]
}
