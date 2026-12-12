# Balanceador: HTTP:80 (CloudFront pone el HTTPS) y destinos por IP en el puerto 3000. Solo manda tráfico a tareas
# que pasan /health/ready (que también revisa la base de datos)

resource "aws_lb" "main" {
  name               = "${var.project_name}-alb"
  load_balancer_type = "application"
  internal           = false
  security_groups    = [aws_security_group.alb.id]
  subnets            = data.aws_subnets.default.ids

  idle_timeout               = 120 # más que los 60 s que CloudFront espera al origen; WebSockets de Socket.IO
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "api" {
  name        = "${var.project_name}-api-tg"
  target_type = "ip"
  protocol    = "HTTP"
  port        = 3000
  vpc_id      = data.aws_vpc.default.id

  deregistration_delay = 30

  health_check {
    path                = "/health/ready"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}
