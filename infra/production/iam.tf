# Dos roles para las tareas de ECS, ninguna llave de AWS:
# - recall-ecs-execution: lo usa ECS para arrancar la tarea (bajar la imagen, escribir logs y leer los secretos)
# - recall-api-task: lo usa el código del API (el bucket, Transcribe y el modelo de Bedrock)
# Sus nombres están fijos en los permisos del bootstrap (infra/bootstrap/main.tf, local.app_roles)

data "aws_iam_policy_document" "ecs_tasks_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:ecs:${var.aws_region}:${data.aws_caller_identity.current.account_id}:*"]
    }
  }
}

resource "aws_iam_role" "ecs_execution" {
  name               = "${var.project_name}-ecs-execution"
  description        = "Arranque de las tareas de Recall: imagen, logs y secretos"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_trust.json
}

resource "aws_iam_role_policy_attachment" "ecs_execution_managed" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "ecs_execution" {
  statement {
    sid       = "RecallProdSecrets"
    actions   = ["ssm:GetParameters"]
    resources = ["${local.ssm_arn_base}/*"]
  }

  # Solo la tarea de tools lo pide (DB_ADMIN_PASSWORD), para crear recall_app antes de migrar
  statement {
    sid       = "SecretoMaestroDeRds"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_db_instance.main.master_user_secret[0].secret_arn]
  }
}

resource "aws_iam_role_policy" "ecs_execution" {
  name   = "${var.project_name}-prod-secrets"
  role   = aws_iam_role.ecs_execution.id
  policy = data.aws_iam_policy_document.ecs_execution.json
}

resource "aws_iam_role" "api_task" {
  name               = "${var.project_name}-api-task"
  description        = "Permisos del codigo del API de Recall: S3, Transcribe y Bedrock"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_trust.json
}

data "aws_iam_policy_document" "api_task" {
  statement {
    sid       = "RecallObjects"
    actions   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.audio.arn}/*"]
  }

  statement {
    sid       = "RecallBucketList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.audio.arn]
  }

  statement {
    sid       = "RecallTranscribe"
    actions   = ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"]
    resources = ["arn:aws:transcribe:${var.aws_region}:${data.aws_caller_identity.current.account_id}:transcription-job/${var.project_name}-*"]
  }

  # El perfil de inferencia us.* reparte entre regiones de EE. UU.: el modelo base se permite en todas
  statement {
    sid     = "RecallBedrock"
    actions = ["bedrock:InvokeModel"]
    resources = [
      "arn:aws:bedrock:${var.aws_region}:${data.aws_caller_identity.current.account_id}:inference-profile/${local.bedrock_model_id}",
      "arn:aws:bedrock:*::foundation-model/${trimprefix(local.bedrock_model_id, "us.")}",
    ]
  }
}

resource "aws_iam_role_policy" "api_task" {
  name   = "${var.project_name}-api-prod"
  role   = aws_iam_role.api_task.id
  policy = data.aws_iam_policy_document.api_task.json
}
