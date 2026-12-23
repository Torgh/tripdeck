package io.github.torgh.tripdeck;

import android.accounts.Account;
import android.app.Activity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.List;

/**
 * Access tokens for the files TripDeck keeps on Google Drive, from Google Play services. Google knows
 * the app by its package name and signing certificate, so there is no client ID or secret in it.
 *
 * There is no "revoke" here on purpose: Google's consent is for the whole Cloud project, so revoking it
 * on the phone would disconnect TripDeck on the PC too.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final String DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";

    private ActivityResultLauncher<IntentSenderRequest> consent;
    /** The call waiting for the answer on Google's consent screen. */
    private PluginCall waiting;

    @Override
    public void load() {
        consent = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), (result) -> {
            PluginCall call = waiting;
            waiting = null;
            if (call == null) return;
            // Google puts the reason in the intent also when the screen was closed because of an error.
            if (result.getData() == null) {
                call.reject("Cancelled", result.getResultCode() == Activity.RESULT_CANCELED ? "CANCELLED" : "FAILED");
                return;
            }
            try {
                answer(call, client().getAuthorizationResultFromIntent(result.getData()));
            } catch (ApiException e) {
                fail(call, e);
            }
        });
    }

    /** With `interactive`, may ask which account and for consent; otherwise fails with NEEDS_CONSENT. */
    @PluginMethod
    public void authorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        String email = call.getString("email");
        AuthorizationRequest.Builder request = AuthorizationRequest.builder().setRequestedScopes(List.of(new Scope(DRIVE_FILE)));
        if (email != null) request.setAccount(new Account(email, "com.google"));
        else if (interactive) request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
        client()
            .authorize(request.build())
            .addOnSuccessListener((result) -> {
                if (!result.hasResolution()) {
                    answer(call, result);
                } else if (!interactive || result.getPendingIntent() == null) {
                    call.reject("Sign in to Google again.", "NEEDS_CONSENT");
                } else if (waiting != null) {
                    call.reject("Already signing in.", "BUSY");
                } else {
                    waiting = call;
                    consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                }
            })
            .addOnFailureListener((e) -> fail(call, e));
    }

    /** Drops a token Google no longer accepts, so the next authorize() returns a new one. */
    @PluginMethod
    public void clearToken(PluginCall call) {
        client()
            .clearToken(ClearTokenRequest.builder().setToken(call.getString("accessToken", "")).build())
            .addOnSuccessListener((done) -> call.resolve())
            .addOnFailureListener((e) -> fail(call, e));
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(getActivity());
    }

    private void answer(PluginCall call, AuthorizationResult result) {
        // Google's screen lets people untick the Drive permission.
        if (result.getAccessToken() == null || !result.getGrantedScopes().contains(DRIVE_FILE)) {
            call.reject("No access to Drive was given.", "NO_ACCESS");
            return;
        }
        call.resolve(new JSObject().put("accessToken", result.getAccessToken()));
    }

    private void fail(PluginCall call, Exception e) {
        int status = e instanceof ApiException ? ((ApiException) e).getStatusCode() : CommonStatusCodes.ERROR;
        String code = switch (status) {
            case CommonStatusCodes.CANCELED -> "CANCELLED";
            case CommonStatusCodes.NETWORK_ERROR -> "OFFLINE";
            // This package and certificate are not registered in the Google Cloud project.
            case CommonStatusCodes.DEVELOPER_ERROR -> "NOT_REGISTERED";
            case CommonStatusCodes.SIGN_IN_REQUIRED, CommonStatusCodes.RESOLUTION_REQUIRED -> "NEEDS_CONSENT";
            default -> "FAILED";
        };
        call.reject(e.getMessage(), code, e);
    }
}
