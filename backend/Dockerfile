# ─────────────────────────────────────────────────────────────────────────────
# Multi-stage Dockerfile cho Spring Boot 3 Backend
# Stage 1: Build JAR bằng Maven
# Stage 2: Runtime image gọn nhẹ Eclipse Temurin 17 JRE Jammy
# ─────────────────────────────────────────────────────────────────────────────

# Stage 1: Build
FROM maven:3.9-eclipse-temurin-17-alpine AS builder
WORKDIR /build

# Cache dependencies
COPY pom.xml .
RUN mvn dependency:go-offline -B

# Compile & package
COPY src ./src
RUN mvn clean package -DskipTests -B

# Stage 2: Runtime
FROM eclipse-temurin:17-jre-jammy
WORKDIR /app

# Tạo non-root user cho bảo mật
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser
USER appuser

# Copy JAR từ stage builder
COPY --from=builder /build/target/*.jar app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-XX:+UseG1GC", "-XX:MaxRAMPercentage=75.0", "-jar", "app.jar"]

