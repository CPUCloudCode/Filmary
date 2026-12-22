<#--
  Passkey / security key registration. Replaces Keycloak's version, whose script asks for the
  name in a native window.prompt after the passkey already exists on the device. Here the name is
  an optional field on the page, cancelling or failing in the browser dialog stays on this page
  with a clear message, and a lost connection keeps the created passkey until it can be saved.
  The posted fields and their names are Keycloak's own (see base/login/webauthn-register.ftl).
-->
<#import "template.ftl" as layout>
<#import "password-commons.ftl" as passwordCommons>
<#-- Passwordless policy (passkeys) requires a discoverable credential; the 2FA policy does not. -->
<#assign passkey = (residentKey!'') == "required" || (requireResidentKey!'') == "Yes">
<@layout.registrationLayout; section>
  <#if section = "header">
    ${msg(passkey?then("webauthn-registration-title", "rlSecurityKeyTitle"))}
  <#elseif section = "form">
    <form id="register" class="rl-form" action="${url.loginAction}" method="post" novalidate>
      <input type="hidden" id="clientDataJSON" name="clientDataJSON"/>
      <input type="hidden" id="attestationObject" name="attestationObject"/>
      <input type="hidden" id="publicKeyCredentialId" name="publicKeyCredentialId"/>
      <input type="hidden" id="authenticatorLabel" name="authenticatorLabel"/>
      <input type="hidden" id="transports" name="transports"/>
      <input type="hidden" id="authenticatorAttachment" name="authenticatorAttachment"/>
      <input type="hidden" id="error" name="error"/>

      <div class="rl-group">
        <label for="rl-passkey-name" class="rl-label">${msg("rlPasskeyName")}</label>
        <input id="rl-passkey-name" class="rl-input" type="text" maxlength="60" autocomplete="off"
               placeholder="${msg(passkey?then("rlPasskeyNamePlaceholder", "rlSecurityKeyNamePlaceholder"))}"
               aria-describedby="rl-passkey-name-help"/>
        <span id="rl-passkey-name-help" class="rl-help">${msg("rlPasskeyNameHint")}</span>
      </div>

      <@passwordCommons.logoutOtherSessions/>

      <p id="rl-webauthn-status" class="rl-status" role="status" aria-live="polite" hidden></p>

      <#-- Enabled by the script once it listens, so an early click is not lost. -->
      <button type="button" id="registerWebAuthn" class="rl-btn rl-btn-primary rl-btn-block rl-btn-lg" disabled>
        ${msg(passkey?then("rlPasskeyCreate", "rlSecurityKeyCreate"))}
      </button>
    </form>

    <#if isAppInitiatedAction?has_content>
      <form action="${url.loginAction}" class="rl-form rl-mt" id="kc-webauthn-settings-form" method="post">
        <button type="submit" class="rl-btn rl-btn-secondary rl-btn-block rl-btn-lg" id="cancelWebAuthnAIA"
                name="cancel-aia" value="true">${msg("doCancel")}</button>
      </form>
    </#if>

    <script type="module">
      <#outputformat "JavaScript">
      import { setupRegistration } from "${url.resourcesPath}/js/taleshelf-passkey-register.js";
      setupRegistration({
        challenge: ${challenge?c},
        userid: ${userid?c},
        username: ${username?c},
        signatureAlgorithms: [<#list signatureAlgorithms as sigAlg>${sigAlg?c},</#list>],
        rpEntityName: ${rpEntityName?c},
        rpId: ${rpId?c},
        attestationConveyancePreference: ${attestationConveyancePreference?c},
        authenticatorAttachment: ${authenticatorAttachment?c},
        requireResidentKey: ${requireResidentKey?c},
        residentKey: ${residentKey?c},
        userVerificationRequirement: ${userVerificationRequirement?c},
        createTimeout: ${createTimeout?c},
        excludeCredentialIds: ${excludeCredentialIds?c},
        messages: {
          waiting: ${msg("rlPasskeyWaiting")?c},
          saving: ${msg("rlPasskeySaving")?c},
          cancelled: ${msg("rlPasskeyCancelled")?c},
          exists: ${msg("rlPasskeyExists")?c},
          offline: ${msg("rlPasskeyOffline")?c},
          failed: ${msg("rlPasskeyFailed")?c},
          unsupported: ${msg("passkey-unsupported-browser-text")?c},
          phone: ${msg("rlPasskeyPhone")?c},
          key: ${msg("rlSecurityKeyName")?c},
          fallback: ${msg(passkey?then("webauthn-passwordless-display-name", "rlSecurityKeyName"))?c}
        }
      });
      </#outputformat>
    </script>
  </#if>
</@layout.registrationLayout>
