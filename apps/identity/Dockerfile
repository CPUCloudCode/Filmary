FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS security-dependencies
# CVE-2026-102554. Pin both the compatible dependency release and its content.
RUN node --input-type=module -e "import {createHash} from 'node:crypto'; import {writeFileSync} from 'node:fs'; import assert from 'node:assert/strict'; const r=await fetch('https://repo.maven.apache.org/maven2/com/google/guava/guava/33.7.2-jre/guava-33.7.2-jre.jar'); assert.ok(r.ok); const b=Buffer.from(await r.arrayBuffer()); assert.equal(createHash('sha256').update(b).digest('hex'),'b530942257fb935f8b2cfaa5f8eb5bd59c555fd8e8d01b8ce98912e077ea606c'); writeFileSync('/guava.jar',b);"
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 AS builder
ENV KC_HEALTH_ENABLED=true KC_DB=postgres
# Keep the filename referenced by Keycloak's upstream classpath. The Maven
# metadata inside the JAR identifies 33.7.2-jre; re-augmentation indexes it below.
# This guard makes a future upstream dependency change require explicit review.
RUN test -f /opt/keycloak/lib/lib/main/com.google.guava.guava-33.6.0-jre.jar
COPY --from=security-dependencies --chown=1000:0 /guava.jar /opt/keycloak/lib/lib/main/com.google.guava.guava-33.6.0-jre.jar
RUN JAVA_OPTS_KC_HEAP='-Xms64m -Xmx512m' /opt/keycloak/bin/kc.sh build
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
COPY --from=builder /opt/keycloak/ /opt/keycloak/
COPY apps/identity/themes/ /opt/keycloak/themes/
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
