<#import "template.ftl" as layout>
<#import "social-login.ftl" as socialLogin>
<#import "user-profile-commons.ftl" as userProfileCommons>
<#import "register-commons.ftl" as registerCommons>
<@layout.registrationLayout displayMessage=messagesPerField.exists('global') displayInfo=true; section>
  <#if section = "header">
    <#if messageHeader??>${kcSanitize(msg("${messageHeader}"))?no_esc}<#else>${msg("rlRegisterTitle")}</#if>
  <#elseif section = "form">
    <form id="kc-register-form" class="rl-form rl-form-register" action="${url.registrationAction}" method="post">
      <@userProfileCommons.userProfileFormFields; callback, attribute>
        <#if callback = "afterField">
          <#if passwordRequired?? && (attribute.name == 'username' || (attribute.name == 'email' && realm.registrationEmailAsUsername))>
            <div class="rl-group rl-span">
              <label for="password" class="rl-label">${msg("password")} <span class="required">*</span></label>
              <div class="rl-input-wrap" dir="ltr">
                <input type="password" id="password" class="rl-input" name="password" autocomplete="new-password"
                       aria-invalid="<#if messagesPerField.existsError('password','password-confirm')>true</#if>"/>
                <button class="rl-pw-toggle" type="button" aria-label="${msg('showPassword')}" aria-controls="password" data-password-toggle
                        data-icon-show="rl-icon rl-icon-eye" data-icon-hide="rl-icon rl-icon-eye-off"
                        data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}">
                  <i class="rl-icon rl-icon-eye" aria-hidden="true"></i>
                </button>
              </div>
              <#if messagesPerField.existsError('password')>
                <span id="input-error-password" class="rl-field-error" aria-live="polite">${kcSanitize(messagesPerField.get('password'))?no_esc}</span>
              </#if>
            </div>
            <div class="rl-group rl-span">
              <label for="password-confirm" class="rl-label">${msg("passwordConfirm")} <span class="required">*</span></label>
              <div class="rl-input-wrap" dir="ltr">
                <input type="password" id="password-confirm" class="rl-input" name="password-confirm" autocomplete="new-password"
                       aria-invalid="<#if messagesPerField.existsError('password-confirm')>true</#if>"/>
                <button class="rl-pw-toggle" type="button" aria-label="${msg('showPassword')}" aria-controls="password-confirm" data-password-toggle
                        data-icon-show="rl-icon rl-icon-eye" data-icon-hide="rl-icon rl-icon-eye-off"
                        data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}">
                  <i class="rl-icon rl-icon-eye" aria-hidden="true"></i>
                </button>
              </div>
              <#if messagesPerField.existsError('password-confirm')>
                <span id="input-error-password-confirm" class="rl-field-error" aria-live="polite">${kcSanitize(messagesPerField.get('password-confirm'))?no_esc}</span>
              </#if>
            </div>
          </#if>
        </#if>
      </@userProfileCommons.userProfileFormFields>

      <@registerCommons.termsAcceptance/>

      <#if !passwordRequired??>
        <p class="rl-hint rl-span">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>
          <span>${msg("rlRegisterEmailHint")}</span>
        </p>
      </#if>

      <#if recaptchaRequired?? && (recaptchaVisible!false)>
        <div class="rl-group rl-span">
          <div class="g-recaptcha" data-size="compact" data-sitekey="${recaptchaSiteKey}" data-action="${recaptchaAction}"></div>
        </div>
      </#if>

      <p class="rl-legal rl-span">${msg("rlRegisterPrivacy")} <a href="${properties.appUrl}/privacy" target="_blank" rel="noopener">${msg("rlPrivacy")}</a>.</p>

      <div class="rl-buttons rl-span">
        <#if recaptchaRequired?? && !(recaptchaVisible!false)>
          <script>
            function onSubmitRecaptcha(token) { document.getElementById("kc-register-form").requestSubmit(); }
          </script>
          <button class="rl-btn rl-btn-primary rl-btn-block rl-btn-lg g-recaptcha" data-sitekey="${recaptchaSiteKey}" data-callback="onSubmitRecaptcha" data-action="${recaptchaAction}" type="submit">${msg("rlRegisterButton")}</button>
        <#else>
          <button class="rl-btn rl-btn-primary rl-btn-block rl-btn-lg" type="submit">${msg("rlRegisterButton")}</button>
        </#if>
      </div>
    </form>
    <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
  <#elseif section = "socialProviders">
    <@socialLogin.buttons/>
  <#elseif section = "info">
    <p>${msg("rlHaveAccount")} <a href="${url.loginUrl}">${msg("doLogIn")}</a></p>
  </#if>
</@layout.registrationLayout>
