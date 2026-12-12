output "state_bucket" {
  description = "Bucket del state de Terraform (variable TF_STATE_BUCKET en GitHub)."
  value       = aws_s3_bucket.state.id
}

output "terraform_plan_role_arn" {
  description = "Rol de los planes en pull requests (variable AWS_TF_PLAN_ROLE_ARN)."
  value       = aws_iam_role.terraform_plan.arn
}

output "terraform_apply_role_arn" {
  description = "Rol de apply y destroy de producción (variable AWS_TF_APPLY_ROLE_ARN)."
  value       = aws_iam_role.terraform_apply.arn
}

output "github_deploy_role_arn" {
  description = "Rol del job deploy (secret AWS_DEPLOY_ROLE_ARN)."
  value       = aws_iam_role.github_deploy.arn
}
