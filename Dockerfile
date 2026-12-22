# Stage 1: Build with Gradle and JDK 21
FROM eclipse-temurin:21-jdk AS builder

WORKDIR /app

# Copy Gradle wrapper and build scripts first for better layer caching
COPY gradlew gradlew.bat settings.gradle build.gradle gradle.properties ./
COPY gradle ./gradle

RUN chmod +x gradlew

# Copy source code and resources
COPY src ./src

# Build the project and assemble l2custom_acis distribution
RUN ./gradlew build copyDependenciesToLibFolder copyDocsFiles --no-daemon

# Stage 2: Runtime image with JRE 21
FROM eclipse-temurin:21-jre

WORKDIR /opt/l2custom_acis

# Copy assembled login, game, sql, and tools directories
COPY --from=builder /app/build/l2custom_acis/ ./

# Ensure shell scripts are executable
RUN chmod +x /opt/l2custom_acis/login/*.sh /opt/l2custom_acis/game/*.sh /opt/l2custom_acis/tools/*.sh

EXPOSE 2106 7777 9014
