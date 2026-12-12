# PostgreSQL 17 en RDS, privada (sin IP pública) y con TLS obligatorio (rds.force_ssl=1 por defecto desde la 15).
# El usuario maestro (recall_admin) tiene la contraseña en Secrets Manager, administrada por RDS: el API no lo usa.
# El usuario del API (recall_app, dueño solo de la base recall) lo crea prisma/bootstrap-db.ts en cada despliegue

resource "aws_db_subnet_group" "main" {
  name        = "${var.project_name}-db-subnets"
  description = "Subnets de la VPC por defecto para la RDS de Recall"
  subnet_ids  = data.aws_subnets.default.ids
}

resource "aws_db_instance" "main" {
  identifier     = "${var.project_name}-prod"
  engine         = "postgres"
  engine_version = "17"
  instance_class = var.db_instance_class

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  username                    = "recall_admin"
  manage_master_user_password = true

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  multi_az               = false

  backup_retention_period    = 1
  auto_minor_version_upgrade = true
  apply_immediately          = true

  # Los datos se pierden al destruir: es la decisión para este proyecto (no se paga un snapshot que nadie usará)
  deletion_protection      = var.deletion_protection
  skip_final_snapshot      = true
  delete_automated_backups = true
}
