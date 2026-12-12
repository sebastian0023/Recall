terraform {
  required_version = ">= 1.11.0" # argumentos de solo escritura (value_wo)

  # El bucket se pasa en `terraform init -backend-config="bucket=..."` (variable TF_STATE_BUCKET en GitHub)
  backend "s3" {
    key          = "recall/production/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }

    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = var.project_name
      Stack     = "production"
      ManagedBy = "Terraform"
    }
  }
}
