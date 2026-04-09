import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import { type AuthSession, parseOAuthCallbackUrl } from "@lecturescribe/shared";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

let supabaseClient: SupabaseClient | null = null;

const hasIdentityApi = () =>
  typeof chrome !== "undefined" &&
  Boolean(chrome.identity?.getRedirectURL) &&
  Boolean(chrome.identity?.launchWebAuthFlow);

const ensureConfigured = () => {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Google sign-in is not configured for this build yet.");
  }

  if (!hasIdentityApi()) {
    throw new Error("Google sign-in is not available in this extension context.");
  }
};

const getSupabaseClient = () => {
  ensureConfigured();

  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
        flowType: "pkce",
      },
    });
  }

  return supabaseClient;
};

const mapAuthSession = (session: Session, user: User): AuthSession => ({
  accessToken: session.access_token,
  refreshToken: session.refresh_token,
  expiresAt: new Date((session.expires_at ?? 0) * 1000).toISOString(),
  user: {
    id: user.id,
    email: user.email ?? "",
    emailVerified: Boolean(user.email_confirmed_at),
  },
});

const buildGoogleSignInError = (error: unknown) => {
  if (error instanceof Error) {
    if (/user interaction required/i.test(error.message) || /canceled/i.test(error.message)) {
      return "Google sign-in was canceled before it finished.";
    }

    return error.message;
  }

  return "Unable to sign in with Google.";
};

export const isGoogleAuthConfigured = () =>
  Boolean(supabaseUrl && supabaseAnonKey && hasIdentityApi());

export const clearGoogleOAuthState = async () => {
  if (!supabaseClient) {
    return;
  }

  await supabaseClient.auth.signOut();
};

export const signInWithGoogle = async () => {
  try {
    const supabase = getSupabaseClient();
    const redirectTo = chrome.identity.getRedirectURL("supabase-auth");
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        scopes: "email profile",
        queryParams: {
          access_type: "offline",
          prompt: "select_account",
        },
        skipBrowserRedirect: true,
      },
    });

    if (error) {
      throw error;
    }

    if (!data.url) {
      throw new Error("Google sign-in could not be started.");
    }

    const callbackUrl = await chrome.identity.launchWebAuthFlow({
      url: data.url,
      interactive: true,
    });

    if (!callbackUrl) {
      throw new Error("Google sign-in was canceled before it returned to LectureScribe.");
    }

    const parsed = parseOAuthCallbackUrl(callbackUrl);
    if (!parsed.ok) {
      throw new Error(parsed.description);
    }

    const exchanged = await supabase.auth.exchangeCodeForSession(parsed.code);
    if (exchanged.error) {
      throw exchanged.error;
    }

    if (!exchanged.data.session || !exchanged.data.user) {
      throw new Error("Google sign-in did not return a valid LectureScribe session.");
    }

    const authSession = mapAuthSession(exchanged.data.session, exchanged.data.user);
    if (!authSession.user.emailVerified) {
      throw new Error("Google sign-in completed, but the account email is not verified.");
    }

    return authSession;
  } catch (error) {
    throw new Error(buildGoogleSignInError(error));
  }
};
