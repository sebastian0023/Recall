# Audio, avatares y JSON de Transcribe. Privado: el navegador solo sube y descarga con URLs firmadas de minutos,
# así que el CORS solo acepta la URL pública y los clientes de var.extra_cors_origins.
# force_destroy: el workflow Destroy lo borra aunque tenga archivos

resource "aws_s3_bucket" "audio" {
  bucket        = "${var.project_name}-audio-prod"
  force_destroy = true
}

resource "aws_s3_bucket_ownership_controls" "audio" {
  bucket = aws_s3_bucket.audio.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "audio" {
  bucket = aws_s3_bucket.audio.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "audio" {
  bucket = aws_s3_bucket.audio.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_cors_configuration" "audio" {
  bucket = aws_s3_bucket.audio.id

  cors_rule {
    allowed_origins = local.cors_origins
    allowed_methods = ["PUT", "GET"]
    allowed_headers = ["Content-Type"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}
