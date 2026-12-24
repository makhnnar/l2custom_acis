# Stage 1: Build with Gradle and JDK 21
FROM eclipse-temurin:21-jdk AS builder

WORKDIR /app

# Copy Gradle wrapper and build scripts first for better layer caching
COPY gradlew gradlew.bat settings.gradle build.gradle gradle.properties ./
COPY gradle ./gradle

RUN chmod +x gradlew

# Copy source code and resources
COPY src ./src

# Test and assemble the runtime files without creating unused Gradle archives
RUN ./gradlew test jar copyDependenciesToLibFolder copyDocsFiles --no-daemon

# Stage 2: Runtime image with JRE 21
FROM eclipse-temurin:21-jre

WORKDIR /opt/l2custom_acis

# Copy assembled login, game, sql, and tools directories
COPY --from=builder /app/build/l2custom_acis/ ./

# The GameServer reads its identity from config, while Docker persists it separately.
COPY docker/start-gameserver.sh /usr/local/bin/start-gameserver

# Ensure shell scripts are executable
RUN chmod +x /opt/l2custom_acis/login/*.sh /opt/l2custom_acis/game/*.sh /opt/l2custom_acis/tools/*.sh /usr/local/bin/start-gameserver

EXPOSE 2106 7777 9014
