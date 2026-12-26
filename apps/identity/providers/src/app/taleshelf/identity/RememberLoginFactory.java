package app.taleshelf.identity;

import java.util.List;
import org.keycloak.Config;
import org.keycloak.authentication.AuthenticationFlowContext;
import org.keycloak.authentication.Authenticator;
import org.keycloak.authentication.AuthenticatorFactory;
import org.keycloak.events.Details;
import org.keycloak.models.AuthenticationExecutionModel.Requirement;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;
import org.keycloak.provider.ProviderConfigProperty;

/**
 * Asks "Stay signed in?". Keycloak only knows that choice from its own form, so sign-ins through
 * Google, Hardcover or Trakt would always end after eight hours. Cookies that outlive the browser
 * need the person's own choice, so nothing is assumed here. Used as the last step of the post-broker
 * flow; it decides nothing about who may sign in. The lifetimes stay the realm's, and a realm without
 * "Remember me" is not asked.
 */
public class RememberLoginFactory implements AuthenticatorFactory {
  public static final String ID = "taleshelf-remember-login";
  private static final String PAGE = "taleshelf-remember.ftl";
  private static final Authenticator STEP = new Step();

  private static final class Step implements Authenticator {
    @Override
    public void authenticate(AuthenticationFlowContext context) {
      if (context.getRealm().isRememberMe()) context.challenge(context.form().createForm(PAGE));
      else context.success();
    }

    @Override
    public void action(AuthenticationFlowContext context) {
      String answer = context.getHttpRequest().getDecodedFormParameters().getFirst("remember");
      if ("yes".equals(answer) && context.getRealm().isRememberMe())
        context.getAuthenticationSession().setAuthNote(Details.REMEMBER_ME, "true");
      else context.getAuthenticationSession().removeAuthNote(Details.REMEMBER_ME);
      context.success();
    }

    @Override
    public boolean requiresUser() {
      return true;
    }

    @Override
    public boolean configuredFor(KeycloakSession session, RealmModel realm, UserModel user) {
      return true;
    }

    @Override
    public void setRequiredActions(KeycloakSession session, RealmModel realm, UserModel user) {}

    @Override
    public void close() {}
  }

  @Override
  public String getId() {
    return ID;
  }

  @Override
  public Authenticator create(KeycloakSession session) {
    return STEP;
  }

  @Override
  public String getDisplayType() {
    return "Taleshelf: stay signed in";
  }

  @Override
  public String getHelpText() {
    return "Asks whether to stay signed in, like \"Remember me\" on the sign-in form.";
  }

  @Override
  public String getReferenceCategory() {
    return null;
  }

  @Override
  public boolean isConfigurable() {
    return false;
  }

  @Override
  public Requirement[] getRequirementChoices() {
    return new Requirement[] {Requirement.REQUIRED, Requirement.DISABLED};
  }

  @Override
  public boolean isUserSetupAllowed() {
    return false;
  }

  @Override
  public List<ProviderConfigProperty> getConfigProperties() {
    return List.of();
  }

  @Override
  public void init(Config.Scope config) {}

  @Override
  public void postInit(KeycloakSessionFactory factory) {}

  @Override
  public void close() {}
}
