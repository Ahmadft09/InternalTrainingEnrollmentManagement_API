# =============================================================================
# Common Dockerfile for a Spring Boot (Maven) backend — hosting on Render
#
# Put this file (and .dockerignore) in the folder that contains pom.xml.
# It works for any project name: no artifact or jar name is hard-coded.
#
# Java version: works unchanged for projects with <java.version> 17 or 21 in pom.xml
# (Java 21 compiles and runs Java 17 code). Only for a NEWER version, e.g. 25,
# change BOTH "21"s below to that number.
# =============================================================================

# ---------- Stage 1: build the jar with Maven ----------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app

# 1) Copy only pom.xml and download dependencies.
#    This layer is cached, so later builds skip the download when only code changes.
COPY pom.xml .
RUN mvn -B -q dependency:go-offline

# 2) Copy the source code and build. Tests are skipped here:
#    run them on your machine before you push (they may need a local MongoDB).
COPY src ./src
RUN mvn -B -q -DskipTests package \
 && cp "$(ls target/*.jar | grep -v -- '-plain.jar' | head -n 1)" /app/app.jar

# ---------- Stage 2: a small image that only runs the jar ----------
FROM eclipse-temurin:21-jre
WORKDIR /app

# Do not run as root
RUN useradd --system --create-home spring
USER spring

COPY --from=build /app/app.jar app.jar

# Render tells the app which port to use in $PORT (default 10000).
# -Dserver.port makes this work even if application.yml/properties has a fixed port.
# MaxRAMPercentage keeps Java inside Render's memory limit (512 MB on the free plan).
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+UseSerialGC -Xss512k"
EXPOSE 8080

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -Dserver.port=${PORT:-8080} -jar app.jar"]
