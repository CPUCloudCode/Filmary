FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS security-dependencies
# CVE-2026-102554. Pin both the compatible dependency release and its content.
COPY apps/identity/fetch-guava.mjs /fetch-guava.mjs
RUN node /fetch-guava.mjs /guava.jar
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 AS keycloak
# Small own step that keeps external sign-ins signed in; compiled against this Keycloak's classes.
FROM eclipse-temurin:21-jdk-alpine@sha256:c07bb82e004a166b5d3d63b84ad70e2e822f228505e2e0c0b8dfdc2890d22f13 AS providers
COPY --from=keycloak /opt/keycloak/lib/lib/main/ /classpath/
COPY apps/identity/providers/ /src/
RUN javac --release 21 -proc:none -cp '/classpath/*' -d /classes $(find /src/src -name '*.java') \
  && cp -r /src/resources/. /classes/ && jar --create --file /taleshelf-identity.jar -C /classes .
FROM keycloak AS builder
ENV KC_HEALTH_ENABLED=true KC_DB=postgres
# Keep the filename referenced by Keycloak's upstream classpath. The Maven
# metadata inside the JAR identifies 33.7.2-jre; re-augmentation indexes it below.
# This guard makes a future upstream dependency change require explicit review.
RUN test -f /opt/keycloak/lib/lib/main/com.google.guava.guava-33.6.0-jre.jar
COPY --from=security-dependencies --chown=1000:0 /guava.jar /opt/keycloak/lib/lib/main/com.google.guava.guava-33.6.0-jre.jar
COPY --from=providers --chown=1000:0 /taleshelf-identity.jar /opt/keycloak/providers/taleshelf-identity.jar
RUN JAVA_OPTS_KC_HEAP='-Xms64m -Xmx512m' /opt/keycloak/bin/kc.sh build
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
COPY --from=builder /opt/keycloak/ /opt/keycloak/
COPY apps/identity/themes/ /opt/keycloak/themes/
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
