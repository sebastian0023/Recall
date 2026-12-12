# Lo que necesita existir ANTES de que GitHub Actions pueda correr Terraform: el bucket del state y los roles que
# asume el pipeline por OIDC. Se aplica una sola vez desde una máquina con credenciales de administrador (ver README).
# El workflow Destroy no lo toca: después de destruir producción, el siguiente apply vuelve a usar estos recursos.

data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}
data "aws_region" "current" {}

# El identity provider de GitHub es de toda la cuenta y lo usan otros proyectos: solo se lee, nunca se crea ni se borra
data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

locals {
  account_id = data.aws_caller_identity.current.account_id
  partition  = data.aws_partition.current.partition
  region     = data.aws_region.current.region

  state_bucket   = "${var.project_name}-${local.account_id}-tfstate"
  production_key = "${var.project_name}/production/terraform.tfstate"

  # Nombres que crea el stack de production (infra/production). Los permisos del pipeline se limitan a ellos
  arn_prefix_ecs = "arn:${local.partition}:ecs:${local.region}:${local.account_id}"
  ecr_repository = "arn:${local.partition}:ecr:${local.region}:${local.account_id}:repository/${var.project_name}-api"
  app_roles = [
    "arn:${local.partition}:iam::${local.account_id}:role/${var.project_name}-ecs-execution",
    "arn:${local.partition}:iam::${local.account_id}:role/${var.project_name}-api-task",
  ]
  audio_bucket = "arn:${local.partition}:s3:::${var.project_name}-audio-prod"
}

# ---------------------------------------------------------------------------------------------------------------------
# Bucket del state (con bloqueo por archivo .tflock: use_lockfile, sin tabla de DynamoDB)
# ---------------------------------------------------------------------------------------------------------------------

resource "aws_s3_bucket" "state" {
  bucket = local.state_bucket

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_ownership_controls" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket = aws_s3_bucket.state.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    id     = "expire-old-state-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }

  depends_on = [aws_s3_bucket_versioning.state]
}

# El state se lee solo por TLS
data "aws_iam_policy_document" "state_bucket" {
  statement {
    sid       = "SoloTLS"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "state" {
  bucket = aws_s3_bucket.state.id
  policy = data.aws_iam_policy_document.state_bucket.json

  depends_on = [aws_s3_bucket_public_access_block.state]
}

# ---------------------------------------------------------------------------------------------------------------------
# Confianza OIDC: quién puede asumir cada rol
# ---------------------------------------------------------------------------------------------------------------------

# Plan: cualquier pull request de este repositorio (los de forks no reciben token OIDC)
data "aws_iam_policy_document" "trust_pull_request" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [data.aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["${var.github_sub_prefix}:pull_request"]
    }
  }
}

# Apply y despliegue: solo los jobs del environment production, que en GitHub solo acepta la rama main
data "aws_iam_policy_document" "trust_environment" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [data.aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["${var.github_sub_prefix}:environment:${var.environment}"]
    }
  }
}

# ---------------------------------------------------------------------------------------------------------------------
# Rol de plan (pull requests): solo lectura, más el archivo de bloqueo del state
# ---------------------------------------------------------------------------------------------------------------------

resource "aws_iam_role" "terraform_plan" {
  name                 = "${var.project_name}-terraform-plan"
  description          = "Terraform plan de Recall desde los pull requests (GitHub OIDC)"
  assume_role_policy   = data.aws_iam_policy_document.trust_pull_request.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy_attachment" "terraform_plan_read_only" {
  role       = aws_iam_role.terraform_plan.name
  policy_arn = "arn:${local.partition}:iam::aws:policy/ReadOnlyAccess"
}

data "aws_iam_policy_document" "terraform_plan" {
  statement {
    sid       = "BloqueoDelState"
    actions   = ["s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/${local.production_key}.tflock"]
  }
}

resource "aws_iam_role_policy" "terraform_plan" {
  name   = "${var.project_name}-terraform-plan"
  role   = aws_iam_role.terraform_plan.id
  policy = data.aws_iam_policy_document.terraform_plan.json
}

# ---------------------------------------------------------------------------------------------------------------------
# Rol de apply (environment production): crea, cambia y destruye infra/production
# ---------------------------------------------------------------------------------------------------------------------

resource "aws_iam_role" "terraform_apply" {
  name                 = "${var.project_name}-terraform-apply"
  description          = "Terraform apply/destroy de la produccion de Recall (GitHub OIDC, environment production)"
  assume_role_policy   = data.aws_iam_policy_document.trust_environment.json
  max_session_duration = 7200 # RDS y CloudFront tardan; un destroy completo pasa de una hora en el peor caso
}

data "aws_iam_policy_document" "terraform_apply" {
  statement {
    sid       = "State"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.state.arn]
  }

  statement {
    sid       = "StateObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/${local.production_key}", "${aws_s3_bucket.state.arn}/${local.production_key}.tflock"]
  }

  # Lecturas sin recurso específico (data sources y refresh)
  statement {
    sid = "Lectura"
    actions = [
      "ec2:Describe*",
      "ec2:GetManagedPrefixListEntries",
      "elasticloadbalancing:Describe*",
      "ecs:Describe*",
      "ecs:List*",
      "ecr:DescribeRepositories",
      "rds:Describe*",
      "rds:ListTagsForResource",
      "ssm:DescribeParameters",
      "logs:DescribeLogGroups",
      "logs:ListTagsForResource",
      "cloudfront:Get*",
      "cloudfront:List*",
      "iam:GetPolicy",
      "iam:GetPolicyVersion",
      "secretsmanager:DescribeSecret",
      "secretsmanager:ListSecrets",
      "tag:GetResources", # verificación al final del workflow Destroy
    ]
    resources = ["*"]
  }

  # Security groups: EC2 no deja limitar su creación por nombre; el rol no puede crear instancias ni redes
  statement {
    sid = "SecurityGroups"
    actions = [
      "ec2:CreateSecurityGroup",
      "ec2:DeleteSecurityGroup",
      "ec2:AuthorizeSecurityGroupIngress",
      "ec2:AuthorizeSecurityGroupEgress",
      "ec2:RevokeSecurityGroupIngress",
      "ec2:RevokeSecurityGroupEgress",
      "ec2:ModifySecurityGroupRules",
      "ec2:UpdateSecurityGroupRuleDescriptionsIngress",
      "ec2:UpdateSecurityGroupRuleDescriptionsEgress",
      "ec2:CreateTags",
      "ec2:DeleteTags",
    ]
    resources = ["*"]
  }

  statement {
    sid     = "Balanceador"
    actions = ["elasticloadbalancing:*"]
    resources = [
      "arn:${local.partition}:elasticloadbalancing:${local.region}:${local.account_id}:loadbalancer/app/${var.project_name}-*",
      "arn:${local.partition}:elasticloadbalancing:${local.region}:${local.account_id}:targetgroup/${var.project_name}-*",
      "arn:${local.partition}:elasticloadbalancing:${local.region}:${local.account_id}:listener/app/${var.project_name}-*",
      "arn:${local.partition}:elasticloadbalancing:${local.region}:${local.account_id}:listener-rule/app/${var.project_name}-*",
    ]
  }

  statement {
    sid     = "Ecs"
    actions = ["ecs:*"]
    resources = [
      "${local.arn_prefix_ecs}:cluster/${var.project_name}",
      "${local.arn_prefix_ecs}:service/${var.project_name}/*",
      "${local.arn_prefix_ecs}:task/${var.project_name}/*",
      "${local.arn_prefix_ecs}:task-definition/${var.project_name}-*",
    ]
  }

  # RegisterTaskDefinition y CreateCluster no aceptan un recurso específico
  statement {
    sid       = "EcsSinRecurso"
    actions   = ["ecs:RegisterTaskDefinition", "ecs:DeregisterTaskDefinition", "ecs:CreateCluster", "ecs:TagResource"]
    resources = ["*"]
  }

  statement {
    sid       = "Ecr"
    actions   = ["ecr:*"]
    resources = [local.ecr_repository]
  }

  statement {
    sid     = "Rds"
    actions = ["rds:*"]
    resources = [
      "arn:${local.partition}:rds:${local.region}:${local.account_id}:db:${var.project_name}-*",
      "arn:${local.partition}:rds:${local.region}:${local.account_id}:subgrp:${var.project_name}-*",
      # Grupos de parámetros y de opciones por defecto que usa la instancia
      "arn:${local.partition}:rds:${local.region}:${local.account_id}:pg:default.*",
      "arn:${local.partition}:rds:${local.region}:${local.account_id}:og:default:*",
    ]
  }

  # manage_master_user_password: RDS crea y borra el secreto rds!db-... con los permisos de quien llama
  statement {
    sid = "SecretoMaestroDeRds"
    actions = [
      "secretsmanager:CreateSecret",
      "secretsmanager:DeleteSecret",
      "secretsmanager:TagResource",
      "secretsmanager:RotateSecret",
      "secretsmanager:PutSecretValue",
    ]
    resources = ["arn:${local.partition}:secretsmanager:${local.region}:${local.account_id}:secret:rds!*"]
  }

  statement {
    sid       = "BucketDeAudio"
    actions   = ["s3:*"]
    resources = [local.audio_bucket, "${local.audio_bucket}/*"]
  }

  statement {
    sid       = "ParametrosSsm"
    actions   = ["ssm:*"]
    resources = ["arn:${local.partition}:ssm:${local.region}:${local.account_id}:parameter/${var.project_name}/prod/*"]
  }

  statement {
    sid     = "Logs"
    actions = ["logs:CreateLogGroup", "logs:DeleteLogGroup", "logs:PutRetentionPolicy", "logs:DeleteRetentionPolicy", "logs:TagResource", "logs:UntagResource", "logs:TagLogGroup"]
    resources = [
      "arn:${local.partition}:logs:${local.region}:${local.account_id}:log-group:/ecs/${var.project_name}-*",
      "arn:${local.partition}:logs:${local.region}:${local.account_id}:log-group:/ecs/${var.project_name}-*:*",
    ]
  }

  # CloudFront no deja limitar CreateDistribution por nombre
  statement {
    sid       = "CloudFront"
    actions   = ["cloudfront:*Distribution*", "cloudfront:TagResource", "cloudfront:UntagResource"]
    resources = ["*"]
  }

  # IAM: solo los dos roles de la app. El rol de apply no puede tocarse a sí mismo ni a los otros roles del bootstrap
  statement {
    sid = "RolesDeLaApp"
    actions = [
      "iam:CreateRole",
      "iam:DeleteRole",
      "iam:GetRole",
      "iam:UpdateRole",
      "iam:UpdateAssumeRolePolicy",
      "iam:TagRole",
      "iam:UntagRole",
      "iam:ListRolePolicies",
      "iam:GetRolePolicy",
      "iam:PutRolePolicy",
      "iam:DeleteRolePolicy",
      "iam:ListAttachedRolePolicies",
      "iam:ListInstanceProfilesForRole",
    ]
    resources = local.app_roles
  }

  # La única política administrada que se puede adjuntar es la de ejecución de ECS
  statement {
    sid       = "PoliticaDeEjecucionDeEcs"
    actions   = ["iam:AttachRolePolicy", "iam:DetachRolePolicy"]
    resources = local.app_roles

    condition {
      test     = "ArnEquals"
      variable = "iam:PolicyARN"
      values   = ["arn:${local.partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"]
    }
  }

  statement {
    sid       = "PasarLosRolesAEcs"
    actions   = ["iam:PassRole"]
    resources = local.app_roles

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }

  # Los roles vinculados a servicios ya existen en la cuenta; esto solo cubre una cuenta donde aún no
  statement {
    sid       = "RolesVinculadosAServicios"
    actions   = ["iam:CreateServiceLinkedRole"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "iam:AWSServiceName"
      values   = ["ecs.amazonaws.com", "elasticloadbalancing.amazonaws.com", "rds.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "terraform_apply" {
  name   = "${var.project_name}-terraform-apply"
  role   = aws_iam_role.terraform_apply.id
  policy = data.aws_iam_policy_document.terraform_apply.json
}

# ---------------------------------------------------------------------------------------------------------------------
# Rol de despliegue (job deploy de ci.yml): imágenes, migraciones y versión nueva del servicio. No cambia infraestructura
# ---------------------------------------------------------------------------------------------------------------------

resource "aws_iam_role" "github_deploy" {
  name                 = "${var.project_name}-github-deploy"
  description          = "Despliegue continuo de Recall a ECS desde GitHub Actions (OIDC, environment production)"
  assume_role_policy   = data.aws_iam_policy_document.trust_environment.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "github_deploy" {
  statement {
    sid       = "EcrLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid = "EcrPushRecallApi"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:InitiateLayerUpload",
      "ecr:UploadLayerPart",
      "ecr:CompleteLayerUpload",
      "ecr:PutImage",
      "ecr:BatchGetImage",
    ]
    resources = [local.ecr_repository]
  }

  statement {
    sid       = "TaskDefinitions"
    actions   = ["ecs:RegisterTaskDefinition", "ecs:DescribeTaskDefinition"]
    resources = ["*"]
  }

  statement {
    sid       = "ServicioDelApi"
    actions   = ["ecs:UpdateService", "ecs:DescribeServices"]
    resources = ["${local.arn_prefix_ecs}:service/${var.project_name}/${var.project_name}-api"]
  }

  statement {
    sid       = "TareaDeMigraciones"
    actions   = ["ecs:RunTask"]
    resources = ["${local.arn_prefix_ecs}:task-definition/${var.project_name}-tools:*"]

    condition {
      test     = "ArnEquals"
      variable = "ecs:cluster"
      values   = ["${local.arn_prefix_ecs}:cluster/${var.project_name}"]
    }
  }

  statement {
    sid     = "EstadoYLogDeLaTarea"
    actions = ["ecs:DescribeTasks", "logs:GetLogEvents"]
    resources = [
      "${local.arn_prefix_ecs}:task/${var.project_name}/*",
      "arn:${local.partition}:logs:${local.region}:${local.account_id}:log-group:/ecs/${var.project_name}-tools:log-stream:*",
    ]
  }

  statement {
    sid       = "PasarSoloLosRolesDeRecallAEcs"
    actions   = ["iam:PassRole"]
    resources = local.app_roles

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "github_deploy" {
  name   = "${var.project_name}-github-deploy"
  role   = aws_iam_role.github_deploy.id
  policy = data.aws_iam_policy_document.github_deploy.json
}
