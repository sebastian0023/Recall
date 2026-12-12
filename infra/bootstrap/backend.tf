# El state del bootstrap vive en el bucket que este mismo stack crea. En una cuenta nueva el bucket aún no existe:
# el primer apply se hace sin este archivo (state local) y después se migra con `terraform init -migrate-state`.
# Los pasos están en el README, sección «Bootstrap (una sola vez)».
terraform {
  backend "s3" {
    bucket       = "recall-750702272375-tfstate"
    key          = "recall/bootstrap/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
}
